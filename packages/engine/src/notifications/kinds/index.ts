import { Effect, Result, Clock, DateTime, Duration, Option } from 'effect'
import { DataStore, ENGINE_AUTHOR } from '../../data/DataStore.ts'
import {
  readHouseholdFile,
  sortedHouseholds,
  newcomersOf,
  withNewcomers,
  writeHousehold,
  type Household,
} from '../../households/Household.ts'
import { claimedPeople } from '../../social/visibility.ts'
import { pinnedAmong } from '../../households/profile-in-use.ts'
import {
  readHouseholdOffers,
  writeHouseholdOffers,
  type StoredOffers,
} from '../../households/collection-file.ts'
import { readPeople, personFile } from '../../people/people.ts'
import { wantedFilms, whoseList } from '../../households/households.ts'
import {
  Environment,
  EngineError,
  engineError,
  TIME_ZONE,
} from '../../runtime/EngineError.ts'
import { Tmdb } from '../../sources/Tmdb.ts'
import {
  serviceIds,
  type WatchProviders,
} from '../../sources/watch-providers.ts'
import {
  isMapping,
  pyStrValue,
  type YamlMapping,
  isSequence,
  pyTruthy,
  type YamlValue,
} from '../../data/yaml.ts'
import type { GitError } from '../../data/git.ts'
import type { EngineServices } from '../../runtime/Engine.ts'
import { Run, Owner } from '../../runtime/Run.ts'
import { type SqliteError, Sqlite } from '../../sqlite/Sqlite.ts'
import {
  isOpen,
  readSession,
  sessionAttendees,
  sessionVersions,
  shownFilms,
  storedTonight,
  readSessionFile,
  writeSession,
} from '../../sessions/file.ts'
import { quietSessions } from '../../sessions/redo.ts'
import { defaultNameSql } from '../../catalog/title-names.ts'
import { authorFor } from '../../sessions/directory.ts'
import type { FailureNews, FailureState } from '../../failures/join.ts'
import { fixedInWords, LACK_WORDS } from '../../failures/words.ts'
import { dayMonthText } from '../../evidence/wording.ts'
import { episodeNotice } from './episode.ts'
import { releasesDue, type DueRelease } from './release.ts'

// The Chegou [arrival] (#657, map #461): a film someone in a Casa wants arrived on one of the Casa's Serviços. Once
// a day, for each Casa with Serviços, the films on its members' current Watchlists (less what each has seen, as Só
// das listas reads them) and on the Lista da Casa (#1176, `households/wanted.ts`) are checked against TMDB's
// Brazilian offers (#478, cached 7 days), at most `[watch_providers] reach` films a Casa a day, the oldest check
// first (never checked is oldest). What each check saw stays in `household-offers/<slug>.json`.
//
// A film that was on none of the Casa's Serviços at its last check and now is on one (under any of the service's
// TMDB ids, #1696) by subscription, free or with ads gives each member an Aviso, "Sal e Ferrugem chegou na
// Netflix", to the film's page. The first check of a film only records. Once per film and Casa, ever: the Casa
// keeps it in `arrivals:`, written with the checks in one commit when it is found, so the kind needs no Session
// field and a second run that day finds nothing new. A push that reaches none of her browsers is not tried again.
// A Casa with a file that cannot be read is passed over, and logged (`eachHousehold`, #4246).
// Without the TMDB key nothing is checked; a TMDB failure stops that Casa's checks for the day, keeping the ones
// before it.

const NAME = 'arrival'

/** What `act` finds in each Casa for the Avisos of `kind`. A Casa with a file
 * that cannot be read finds nothing, and the others go on (#4246). The log has
 * its slug and the error's code: the message may quote the file. */
const eachHousehold = <A, E, R>(
  kind: string,
  act: (
    household: Household,
  ) => Effect.Effect<ReadonlyArray<A>, E | EngineError, R>,
) =>
  Effect.gen(function* () {
    const skip = (slug: string, code: string) =>
      Effect.as(
        Effect.logWarning(
          `notifications: ${kind} skipped Casa ${slug}, a file it needs cannot be read: ${code}`,
        ),
        [],
      )
    const { readable, unreadable } = yield* sortedHouseholds
    for (const { slug, error } of unreadable) yield* skip(slug, error.code)
    const found = yield* Effect.forEach(readable, (household) =>
      act(household).pipe(
        Effect.catchIf(
          (error) =>
            error instanceof EngineError && error.code === 'invalid_data',
          () => skip(household.slug, 'invalid_data'),
        ),
      ),
    )
    return found.flat()
  })

/** The services offering the film without paying for it alone. */
const freeToUs = (offers: WatchProviders | null) =>
  offers === null ? [] : [...offers.flatrate, ...offers.free, ...offers.ads]

/** A film that arrived, and the Casa's service it arrived on. */
interface Arrival {
  readonly film: string
  readonly service: string
}

/** Each of the Casa's services, in its order, as all its TMDB ids (#1696):
 * a service TMDB lists under two ids is one service (#938). Without TMDB's
 * list of services, the ids as stored; a failure here most likely means
 * TMDB is out, and then the Casa's checks stop at their first film anyway. */
const householdServiceIds = (household: Household) =>
  Effect.gen(function* () {
    const listed = yield* Effect.result((yield* Tmdb).streamingServices)
    const known = Result.isSuccess(listed) ? listed.success : null
    return household.services.map((id) => serviceIds(known, id))
  })

/** Today's checks of one Casa, and the films that arrived. */
const checkHousehold = (household: Household, today: string) =>
  Effect.gen(function* () {
    const { weights } = yield* Environment
    const tmdb = yield* Tmdb
    const wanted = yield* wantedFilms(household)
    const before = yield* readHouseholdOffers(household.slug)
    const services = yield* householdServiceIds(household)
    const ours = new Set(services.flatMap((ids) => [...ids]))
    const due = [...wanted.keys()]
      .filter((film) => !household.arrivals.has(film))
      .toSorted(
        (a, b) =>
          (before[a]?.checked ?? '').localeCompare(before[b]?.checked ?? '') ||
          a.localeCompare(b),
      )
      .slice(0, weights.watch_providers.reach)
    const checked: Record<string, StoredOffers[string]> = {}
    const arrived: Arrival[] = []
    for (const film of due) {
      const answer = yield* Effect.result(tmdb.watchProviders(film))
      if (Result.isFailure(answer)) {
        yield* Effect.logWarning(
          `notifications: arrival stopped for ${household.slug} at ${film}`,
        )
        break
      }
      const offers = freeToUs(answer.success)
      checked[film] = {
        checked: today,
        services: [...new Set(offers.map((o) => o.id))],
      }
      const last = before[film]
      if (last === undefined || last.services.some((id) => ours.has(id)))
        continue
      // The first of the Casa's services, in its order, that has it.
      const on = services
        .map((ids) => offers.find((o) => ids.has(o.id)))
        .find((o) => o !== undefined)
      if (on !== undefined) arrived.push({ film, service: on.name })
    }
    // The films still wanted keep their last check; the others go.
    const kept = Object.fromEntries(
      [...wanted.keys()].flatMap((film) => {
        const seen = checked[film] ?? before[film]
        return seen === undefined ? [] : [[film, seen] as const]
      }),
    )
    return { wanted, kept, arrived }
  })

/** One Casa's Avisos today, its checks and `arrivals:` written in one
 * commit by the engine. */
const householdArrivals = (
  household: Household,
  today: string,
  names: ReadonlyMap<string, string>,
) =>
  Effect.gen(function* () {
    const { wanted, kept, arrived } = yield* checkHousehold(household, today)
    const store = yield* DataStore
    const told = yield* store.transactionFiles(
      {
        author: ENGINE_AUTHOR,
        message: `arrival ${household.slug} ${today}: ${arrived.length} arrived`,
      },
      () =>
        Effect.gen(function* () {
          yield* writeHouseholdOffers(household.slug, kept)
          if (arrived.length === 0) return []
          // Read again: another run may have told some of them since.
          const now = yield* readHouseholdFile(household.slug)
          if (now === null) return []
          const fresh = arrived.filter((a) => !now.arrivals.has(a.film))
          if (fresh.length === 0) return []
          const arrivals = new Map(now.arrivals)
          for (const a of fresh) arrivals.set(a.film, today)
          yield* writeHousehold({ ...now, arrivals })
          return fresh.map((a) => ({ ...a, members: now.members }))
        }),
    )
    return told.flatMap(({ film, service, members }) =>
      members.map((person): FilmNotification => ({
        kind: NAME,
        session: null,
        film,
        person,
        title: `${wanted.get(film)!.title} chegou na ${service}`,
        body: whoseList(person, wanted.get(film)!, names),
        target: 'film',
        tag: `${NAME}:${household.slug}:${film}`,
      })),
    )
  })

const arrival: NotificationKind = {
  name: NAME,
  field: null,
  due: (today) =>
    Effect.gen(function* () {
      const { sourceKeys } = yield* Environment
      if (sourceKeys.FILMES_TMDB_CHAVE === undefined) return []
      const names = new Map(
        (yield* readPeople).map((p) => [p.slug, p.name] as const),
      )
      return yield* eachHousehold(NAME, (household) =>
        household.services.length > 0
          ? householdArrivals(household, today, names)
          : Effect.succeed([]),
      )
    }),
}

// An Aviso [notification] (map #457): what the daily sender pushes to one Pessoa about one Session, or about one
// film (the Chegou, #657). Each kind says which Avisos are
// due today and in which field of the Session file a sent one is remembered (`notified.ts`), or remembers them
// itself.

/** Where tapping an Aviso about a Session leads: the Como foi page of the
 * Session and the Pessoa (`quickReaction`), Contar como foi of the Session
 * (`tell`), or the Session link with the Pessoa chosen (`sessionLink`); an
 * Aviso about a film leads to the film's page (`film`, the Chegou, #657), and
 * one about a Falha to its page in Operações (`failure`, #2927); one about
 * who put her in a Casa, to her PIN (`pin`, #3671); one about a Casa that
 * asks for the Chave do Finder, to the requests in Operações (`keyRequests`,
 * #4022).
 * The sender builds the URL. */
export type NotificationTarget =
  | 'quickReaction'
  | 'tell'
  | 'sessionLink'
  | 'film'
  | 'episode'
  | 'failure'
  | 'pin'
  | 'keyRequests'

interface NotificationBase {
  readonly kind: string
  /** The Pessoa's slug. */
  readonly person: string
  readonly title: string
  readonly body: string
  /** One per subject and kind: a newer Aviso replaces the older one. */
  readonly tag: string
}

/** An Aviso about a Session, remembered in its file (`notified.ts`). */
export interface SessionNotification extends NotificationBase {
  readonly session: string
  readonly target: Exclude<
    NotificationTarget,
    'film' | 'episode' | 'failure' | 'pin' | 'keyRequests'
  >
}

/** An Aviso about a film, which its kind remembered when it found it due:
 * the sender marks no Session for it. */
export interface FilmNotification extends NotificationBase {
  readonly session: null
  readonly film: string
  readonly target: 'film'
}

/** An Aviso about a Falha, for an admin; the Falha's own row says that it
 * was told (`joinFailure`). */
export interface FailureNotification extends NotificationBase {
  readonly session: null
  readonly failure: number
  readonly target: 'failure'
}

/** An Aviso to whom someone put in a Casa; the Casa forgets that she was not
 * told when its kind finds it due. */
interface NewcomerNotification extends NotificationBase {
  readonly session: null
  readonly target: 'pin'
}

/** An Aviso about a Casa that asks for the Chave do Finder, for an admin; the
 * request itself waits in Operações. */
interface KeyRequestNotification extends NotificationBase {
  readonly session: null
  readonly target: 'keyRequests'
}

interface EpisodeNotification extends NotificationBase {
  readonly session: null
  readonly target: 'episode'
  readonly show: string
  readonly season: number | null
  readonly episode: string | null
}

export type Notification =
  | EpisodeNotification
  | NewcomerNotification
  | KeyRequestNotification
  | SessionNotification
  | FilmNotification
  | FailureNotification

export interface NotificationKind {
  readonly name: string
  /** The Session field that remembers who got it, `{slug: date}`; null
   * for a kind whose Avisos are about no Session. */
  readonly field: string | null
  /** The Avisos due `today`. A kind with no Session field remembers what
   * it found here, so calling it again the same day finds nothing new. */
  readonly due: (
    today: string,
  ) => Effect.Effect<
    ReadonlyArray<Notification>,
    EngineError | SqliteError | GitError,
    EngineServices | Run
  >
}

/** The slugs the Session's `field` says were notified. */
const notifiedIn = (front: YamlMapping, field: string): ReadonlySet<string> => {
  const notified = front.get(field)
  return new Set(
    isMapping(notified) ? [...notified.keys()].map(pyStrValue) : [],
  )
}

// The Convite [invite] (#585, map #457): a Session's new Presentes learn of it at once. When a Dono opens a
// Session, every Presente; when a Dono adds Presentes by Editar Presentes, only those not in the previous version.
// Never the Dono who opened it (`owner:` of the Session) nor the Dono who acts, and each Presente once per Session,
// ever (`invited:` in the Session file), so a redo invites no one. "<Dono> abriu uma Sessão com você", to the
// Session link with her chosen. It goes right after the Session's commit (`sendSessionInvites`), never from the
// daily run: an invite that did not reach her today is not worth sending tomorrow.

const InviteNAME = 'invite'
const FIELD = 'invited'

/** The Presentes of the current version who were not in the previous one
 * (all of them in the first). */
const newcomers = (front: YamlMapping): string[] => {
  const versions = sessionVersions(front)
  const previous = versions.at(-2)
  const before = new Set(
    previous === undefined ? [] : sessionAttendees(previous),
  )
  return sessionAttendees(front).filter((p) => !before.has(p))
}

/** The Convites Session `id` owes now, as the logged-in Dono (`Owner`)
 * acts: none once it is told. */
const sessionInvites = (id: string) =>
  Effect.gen(function* () {
    const { frontmatter: front } = yield* readSession(id)
    if (!isOpen(front)) return []
    const opener = pyStrValue(front.get('owner') ?? null)
    const actor = (yield* Owner) ?? opener
    const skip = new Set([opener, actor, ...notifiedIn(front, FIELD)])
    const people = yield* readPeople
    const name = people.find((p) => p.slug === actor)?.name ?? actor
    return newcomers(front)
      .filter((person) => !skip.has(person))
      .map((person): Notification => ({
        kind: InviteNAME,
        session: id,
        person,
        title: `${name} abriu uma Sessão com você`,
        body: 'Vote na lista de hoje',
        target: 'sessionLink',
        tag: `${InviteNAME}:${id}`,
      }))
  })

const invite: NotificationKind = {
  name: InviteNAME,
  field: FIELD,
  due: () => Effect.succeed([]),
}

// The Lembrete [reminder] (#580, map #457): a Session whose last activity was on day D is due on D+1, or until D+3
// when the sender missed a day. Each Presente without a reaction in the Feedback gets one per Session, ever
// (`reminded:` in the Session file). With a film (tonight's or the Feedback's), every such Presente: "Como foi
// <filme>?", to the Como foi page. Without one, only the Donos among the Presentes: "O que vocês viram ontem?", to
// Contar como foi. "Não vimos nada" is skipped.

const ReminderNAME = 'reminder'
const ReminderFIELD = 'reminded'

/** The Presentes who reacted in the Feedback. */
const reacted = (front: YamlMapping): ReadonlySet<string> => {
  const feedback = front.get('feedback')
  const list = isMapping(feedback) ? feedback.get('reactions') : null
  return new Set(
    (isSequence(list) ? list : [])
      .filter(isMapping)
      .map((r) => pyStrValue(r.get('person') ?? null)),
  )
}

/** The film's title as some version's screen has it, else the Catalog's,
 * else its IMDb id. */
const filmTitle = (front: YamlMapping, film: string) =>
  Effect.gen(function* () {
    for (const version of sessionVersions(front))
      for (const shown of shownFilms(version))
        if (shown.id === film && shown.title !== null) return shown.title
    const row = yield* (yield* Sqlite).read((db) =>
      db.get(
        `SELECT ${defaultNameSql('filmes')} AS titulo FROM filmes WHERE id = ?`,
        film,
      ),
    )
    return row === undefined ? film : String(row['titulo'])
  })

/** The film the Session is about: the Feedback's, or tonight's while it
 * is open; null without one. */
const sessionFilm = (front: YamlMapping) =>
  Effect.gen(function* () {
    if (!isOpen(front)) {
      const chosen = front.get('chosen')
      const id = pyStrValue(chosen ?? null)
      return { id, title: yield* filmTitle(front, id) }
    }
    const tonight = storedTonight(front)
    return tonight === null ? null : { id: tonight.film, title: tonight.title }
  })

const toldNothing = (front: YamlMapping): boolean =>
  !isOpen(front) && !pyTruthy(front.get('chosen') ?? null)

const sessionReminders = (
  id: string,
  front: YamlMapping,
  owners: ReadonlySet<string>,
) =>
  Effect.gen(function* () {
    if (toldNothing(front)) return []
    const skip = new Set([
      ...reacted(front),
      ...notifiedIn(front, ReminderFIELD),
    ])
    const film = yield* sessionFilm(front)
    return sessionAttendees(front)
      .filter((p) => !skip.has(p) && (film !== null || owners.has(p)))
      .map((person): Notification => ({
        kind: ReminderNAME,
        session: id,
        person,
        ...(film === null
          ? {
              title: 'O que vocês viram ontem?',
              body: 'Conte como foi a Sessão',
              target: 'tell',
            }
          : {
              title: `Como foi ${film.title}?`,
              body: 'Dá a nota em 1 toque',
              target: 'quickReaction',
            }),
        tag: `${ReminderNAME}:${id}`,
      }))
  })

const reminder: NotificationKind = {
  name: ReminderNAME,
  field: ReminderFIELD,
  due: (today) =>
    Effect.gen(function* () {
      const owners = new Set(
        (yield* readPeople).filter((p) => p.owner).map((p) => p.slug),
      )
      const due: Notification[] = []
      for (const { id, frontmatter } of yield* quietSessions(today, 1, 3))
        due.push(...(yield* sessionReminders(id, frontmatter, owners)))
      return due
    }),
}

// The Falha [failure] (#2927): each admin learns at once of a Falha never seen, or of a fixed one that came back
// (`sendFailureNews`), and never of a repeat; and of where the hourly routine left one (#2933). It says the technical part only: who met it and on which title stay in
// Operações. Like the Convite, one that reached no browser is not tried again.

const FailureNAME = 'failure'

const failureKind: NotificationKind = {
  name: FailureNAME,
  field: null,
  due: () => Effect.succeed([]),
}

const CLIENT_WORDS = {
  site: 'No site',
  phone: 'No celular',
  tv: 'Na TV',
  server: 'No servidor',
} as const

const FAILURE_TITLES: Readonly<Record<FailureState, string>> = {
  new: 'Falha nova',
  returned: 'Falha voltou',
  investigating: 'Falha espera você',
  fixed: 'Falha corrigida',
  not_repeated: 'Falha não repetida',
  ignored: 'Falha ignorada',
}

const failureNotification = (
  {
    failure,
    state,
    client,
    code,
    version,
    fixedIn,
    button,
    lacking = [],
  }: FailureNews,
  person: string,
): FailureNotification => ({
  kind: FailureNAME,
  session: null,
  failure,
  person,
  title:
    button && state === 'new'
      ? 'Problema relatado'
      : `${FAILURE_TITLES[state]}: ${button ? 'problema relatado' : code}`,
  body: [
    CLIENT_WORDS[client] + (version === null ? '' : `, versão ${version}`),
    ...(fixedIn === null ? [] : [`Corrigida em ${fixedInWords(fixedIn)}`]),
    ...(lacking.length === 0
      ? []
      : [`Falta: ${lacking.map((word) => LACK_WORDS[word]).join(', ')}`]),
  ].join('. '),
  target: 'failure',
  tag: `${FailureNAME}:${failure}`,
})

// The newcomer (#3671): whoever has a Conta of her own and was put in a Casa by someone else learns it, since its
// members then open her whole profile and only a PIN of hers closes it. Nothing waits for her answer. The Casa keeps
// who was not told (`newcomers:`), and this takes them out as it finds them, so each is told once. The app sends it
// right after the change (`sendNewcomers`), and the daily run sends what was left: after a crash, or once she has a
// Conta and a browser that takes it. Like the Convite, one whose push failed is not tried again.

const NewcomerNAME = 'newcomer'

/** Who can be told now: she has a Conta, and a browser that takes the kind. */
const reachable = (people: Iterable<string>) =>
  Effect.gen(function* () {
    const claimed = new Set(yield* claimedPeople)
    return new Set(
      yield* Effect.filter([...people], (person) =>
        claimed.has(person)
          ? Effect.map(readFile(pushFile(person)), (browsers) =>
              browsers.some((browser) => takesKind(browser, NewcomerNAME)),
            )
          : Effect.succeed(false),
      ),
    )
  })

/** Takes out of a Casa who is told now, those still in it with who put them
 * there. */
const takeNewcomers = (slug: string, told: ReadonlySet<string>) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    return yield* store.transactionFiles(
      { author: ENGINE_AUTHOR, message: `newcomers told in ${slug}` },
      () =>
        Effect.gen(function* () {
          const now = yield* readHouseholdFile(slug)
          if (now === null) return []
          const untold = [...newcomersOf(now)]
          const telling = untold.filter(([person]) => told.has(person))
          if (telling.length === 0) return []
          const waiting = untold.filter(([person]) => !told.has(person))
          yield* writeHousehold(withNewcomers(now, new Map(waiting)))
          return telling
            .filter(([person]) => now.members.includes(person))
            .map(([person, by]) => ({ person, by, name: now.name }))
        }),
    )
  })

const dueNewcomers = Effect.gen(function* () {
  const names = new Map((yield* readPeople).map((p) => [p.slug, p.name]))
  return yield* eachHousehold(NewcomerNAME, (household) =>
    Effect.gen(function* () {
      const ready = yield* reachable(newcomersOf(household).keys())
      if (ready.size === 0) return []
      const told = yield* takeNewcomers(household.slug, ready)
      const pinned = yield* pinnedAmong(told.map(({ person }) => person))
      return told.map(({ person, by, name }): Notification => ({
        kind: NewcomerNAME,
        session: null,
        person,
        title: `${names.get(by) ?? 'Alguém'} pôs você na Casa "${name}"`,
        body: pinned.has(person)
          ? 'Quem é desta Casa abre seu perfil inteiro com o seu PIN.'
          : 'Quem é desta Casa abre seu perfil inteiro. Crie um PIN para fechar.',
        target: 'pin',
        tag: `${NewcomerNAME}:${household.slug}`,
      }))
    }),
  )
})

const newcomer: NotificationKind = {
  name: NewcomerNAME,
  field: null,
  due: () => dueNewcomers,
}

// The Estreou [release] (#3834): a film of her Watchlist opened in Brazil's cinemas, or came out on digital there.
// `release.ts` decides who hears what; here are its words. After the others sent daily, so that a file it
// cannot read holds back none of them.

const RELEASE = 'release'

/** The news itself; the title is the film alone, because a closed notification
 * on a phone cuts it after some ten letters (#4287). */
const RELEASE_WORDS = {
  cinema: {
    today: 'Estreia hoje nos cinemas',
    since: (day: string) => `Nos cinemas desde ${day}`,
  },
  digital: {
    today: 'Sai hoje em digital',
    since: (day: string) => `Em digital desde ${day}`,
  },
} as const

const releaseNotification = (
  { person, film, title, type, date }: DueRelease,
  today: string,
): FilmNotification => {
  const words = RELEASE_WORDS[type]
  return {
    kind: RELEASE,
    session: null,
    film,
    person,
    title,
    body: `${date === today ? words.today : words.since(dayMonthText(date))}. Está na sua lista`,
    target: 'film',
    tag: `${RELEASE}:${type}:${film}`,
  }
}

/** Whoever has a browser that takes the kind. One whose browsers cannot be
 * read is passed over, and logged. */
const takers = (kind: string) =>
  Effect.gen(function* () {
    const slugs = (yield* (yield* DataStore).list(PUSH_FOLDER))
      .filter((path) => path.endsWith('.json'))
      .map((path) => path.slice(PUSH_FOLDER.length + 1, -'.json'.length))
    return yield* Effect.filter(slugs, (slug) =>
      readFile(pushFile(slug)).pipe(
        Effect.map((browsers) =>
          browsers.some((browser) => takesKind(browser, kind)),
        ),
        Effect.catchIf(
          ({ code }) => code === 'invalid_data',
          ({ code }) =>
            Effect.as(
              Effect.logWarning(
                `notifications: ${kind} skipped ${slug}, her browsers cannot be read: ${code}`,
              ),
              false,
            ),
        ),
      ),
    )
  })

const release: NotificationKind = {
  name: RELEASE,
  field: null,
  due: (today) =>
    Effect.gen(function* () {
      const due = yield* releasesDue(takers(RELEASE), today)
      return due.map((one) => releaseNotification(one, today))
    }),
}

// The Pedido da Chave do Finder [key request] (#4022): each admin learns at once that a Casa asked. Only a new request
// sends one (`requestPlatformKey`'s `fresh`), and one that reached no browser is not tried again: the request waits in
// Operações.

const KeyRequestNAME = 'keyRequest'

const keyRequest: NotificationKind = {
  name: KeyRequestNAME,
  field: null,
  due: () => Effect.succeed([]),
}

const keyRequestNotifications = (household: string) =>
  Effect.gen(function* () {
    const casa = yield* readHouseholdFile(household)
    if (casa === null) return []
    return (yield* readPeople)
      .filter((person) => person.admin)
      .map(({ slug }): Notification => ({
        kind: KeyRequestNAME,
        session: null,
        person: slug,
        title: `${casa.name} pede a Chave do Finder`,
        body: 'Aprove ou recuse em Operações.',
        target: 'keyRequests',
        tag: `${KeyRequestNAME}:${household}`,
      }))
  })

// Deliver Avisos in this order.

export const NOTIFICATION_KINDS: ReadonlyArray<NotificationKind> = [
  reminder,
  invite,
  arrival,
  newcomer,
  release,
  {
    name: 'episode',
    field: null,
    due: (today) =>
      Effect.gen(function* () {
        const midnight = DateTime.makeZonedUnsafe(today, {
          timeZone: TIME_ZONE,
          adjustForTimeZone: true,
        })
        const noon = DateTime.setParts(midnight, { hour: SENDING_HOUR })
        const notices: Notification[] = []
        for (const person of yield* takers('episode')) {
          // One digest per person, using the newest opted-in browser with a zone.
          const browsers = yield* readFile(pushFile(person))
          const zone =
            browsers.findLast((s) => s.timeZone && takesKind(s, 'episode'))
              ?.timeZone ?? TIME_ZONE
          const localDay = DateTime.formatIsoDate(
            DateTime.setZoneNamedUnsafe(noon, zone),
          )
          const due = yield* episodeNotice(person, today, localDay, zone).pipe(
            Effect.catchTag('EngineError', ({ code }) =>
              Effect.as(
                Effect.logWarning(`notifications: episode skipped: ${code}`),
                [],
              ),
            ),
          )
          notices.push(...due)
        }
        return notices
      }),
  },
  failureKind,
  keyRequest,
]

/** The kind by name; an unknown one is `invalid_usage`. */
const notificationKind = (name: string) => {
  const kind = NOTIFICATION_KINDS.find((k) => k.name === name)
  return kind === undefined
    ? engineError('invalid_usage', `não há Aviso do tipo '${name}'`)
    : Effect.succeed(kind)
}

// Who got an Aviso of a Session, so no one gets it twice: the kind's field in the Session file, `{<slug>: <date>}`
// (`reminded:` for the Lembrete).

export interface MarkNotifiedRequest {
  readonly kind: string
  readonly session: string
  readonly person: string
  /** `YYYY-MM-DD`. */
  readonly date: string
}

/** The Session field of `kind`; a kind about no Session has none. */
const sessionField = (kind: string) =>
  Effect.flatMap(notificationKind(kind), ({ field }) =>
    field === null
      ? engineError('invalid_usage', `o Aviso '${kind}' não é de uma Sessão`)
      : Effect.succeed(field),
  )

/** Records that `person` got the Aviso `kind` of `session` on `date`, in
 * one commit by the engine; true when this call marked her. Marking again
 * keeps the first date and gives false: the daily sender marks before it
 * sends, so two processes never send her the same Aviso. */
export const markNotified = (request: MarkNotifiedRequest) =>
  Effect.gen(function* () {
    const field = yield* sessionField(request.kind)
    const store = yield* DataStore
    return yield* store.transaction(
      {
        author: ENGINE_AUTHOR,
        message: `${request.kind} ${request.person} in session ${request.session}`,
      },
      () =>
        Effect.gen(function* () {
          const { frontmatter, body } = yield* readSessionFile(request.session)
          const before = frontmatter.get(field)
          const notified = new Map<string, YamlValue>(
            isMapping(before) ? before : [],
          )
          if (notified.has(request.person)) return false
          notified.set(request.person, request.date)
          const front = new Map(frontmatter)
          front.set(field, notified)
          yield* writeSession(request.session, front, body)
          return true
        }),
    )
  })

/** Takes back the mark of `person`, when an Aviso marked for her reached
 * none of her browsers: the next day's run tries again. */
const unmarkNotified = (request: Omit<MarkNotifiedRequest, 'date'>) =>
  Effect.gen(function* () {
    const field = yield* sessionField(request.kind)
    const store = yield* DataStore
    yield* store.transaction(
      {
        author: ENGINE_AUTHOR,
        message: `${request.kind} ${request.person} in session ${request.session} not delivered`,
      },
      () =>
        Effect.gen(function* () {
          const { frontmatter, body } = yield* readSessionFile(request.session)
          const before = frontmatter.get(field)
          if (!isMapping(before) || !before.has(request.person)) return
          const notified = new Map<string, YamlValue>(before)
          notified.delete(request.person)
          const front = new Map(frontmatter)
          if (notified.size === 0) front.delete(field)
          else front.set(field, notified)
          yield* writeSession(request.session, front, body)
        }),
    )
  })

// Inscrições de aviso [pushSubscription] (#578, map #457): the browsers a Pessoa gets Avisos on, one entry per push
// endpoint, in `push/<slug>.json` on the DataStore:
//
//     [{"endpoint": "https://...", "keys": {"p256dh": "...", "auth": "..."},
//       "created_on": "2026-11-20", "device": "Chrome no Android",
//       "kinds": ["reminder"], "offered": ["reminder", "invite"]}]
//
// `kinds` are the Aviso kinds the browser takes; without it, every kind, also one a later map adds. `offered` are the
// kinds there were when she chose (#3671): one added since is not one she turned off, so the browser takes it, unless
// she had turned all of them off. An entry from before the field, or written by an image without it, chose among
// `FIRST_OFFERED`. An endpoint
// belongs to one Pessoa at a time: subscribing it for another moves it (a shared phone). Subscribing the same
// endpoint again for her replaces the keys and the device and keeps the date and the kinds. A file left empty is
// removed. Each write is one store transaction, signed by the caller: `author` when given (a link write signs as
// the Session's Dono), else the logged-in Pessoa.

const PUSH_FOLDER = 'push'

export interface PushKeys {
  readonly p256dh: string
  readonly auth: string
}

/** What the browser gives when it subscribes, and the device's label. */
export interface NewPushSubscription {
  readonly endpoint: string
  readonly keys: PushKeys
  /** A short label, "Chrome no Android" (`deviceLabel`). */
  readonly device: string
  readonly timeZone?: string
  /** The Aviso kinds it takes; omitted or null, every kind. */
  readonly kinds?: ReadonlyArray<string> | null
}

export interface PushSubscription {
  readonly endpoint: string
  readonly keys: PushKeys
  readonly created_on: string
  readonly device: string
  readonly timeZone?: string
  /** The Aviso kinds it takes; null, every kind. */
  readonly kinds: ReadonlyArray<string> | null
  /** What a newer version wrote and this one does not know, kept for it
   * (#5081): the other fields, and the kinds it offered and she takes. */
  readonly unknown?: {
    readonly fields: Readonly<Record<string, unknown>>
    readonly kinds: ReadonlyArray<string>
    readonly offered: ReadonlyArray<string>
  }
}

/** Who signs a write: the Pessoa's slug, else the logged-in one. */
export interface PushWriteOptions {
  readonly author?: string
}

type PushEffect<A> = Effect.Effect<
  A,
  EngineError | SqliteError | GitError,
  EngineServices | Run
>

/** Whether the subscription takes Avisos of `kind`. */
export const takesKind = (
  subscription: PushSubscription,
  kind: string,
): boolean => subscription.kinds === null || subscription.kinds.includes(kind)

const pushFile = (slug: string) => `${PUSH_FOLDER}/${slug}.json`

const invalid = (path: string) =>
  engineError('invalid_data', `${path} não é uma lista de Inscrições de aviso`)

const isText = (value: unknown): value is string => typeof value === 'string'

/** The kinds there were before `offered` was kept. */
const FIRST_OFFERED = ['reminder', 'invite', 'arrival', 'failure']

/** What she chose, with the kinds that came after. */
const withLater = (kinds: ReadonlyArray<string>, offered: unknown) => {
  if (kinds.length === 0) return kinds
  const seen: ReadonlyArray<unknown> = Array.isArray(offered)
    ? offered
    : FIRST_OFFERED
  const later = NOTIFICATION_KINDS.map(({ name }) => name).filter(
    (name) => !seen.includes(name) && !kinds.includes(name),
  )
  return [...kinds, ...later]
}

const ENTRY_FIELDS: ReadonlySet<string> = new Set([
  'endpoint',
  'keys',
  'created_on',
  'device',
  'kinds',
  'offered',
  'timeZone',
])

const isKnownKind = (kind: string) =>
  NOTIFICATION_KINDS.some(({ name }) => name === kind)

const unknownOf = (
  entry: Readonly<Record<string, unknown>>,
  kinds: ReadonlyArray<string>,
): Pick<PushSubscription, 'unknown'> => {
  const offered: ReadonlyArray<unknown> = Array.isArray(entry['offered'])
    ? entry['offered']
    : []
  const fields = Object.entries(entry).filter(([key]) => !ENTRY_FIELDS.has(key))
  const unknown = {
    fields: Object.fromEntries(fields),
    kinds: kinds.filter((kind) => !isKnownKind(kind)),
    offered: offered.filter(isText).filter((kind) => !isKnownKind(kind)),
  }
  return fields.length + unknown.kinds.length + unknown.offered.length === 0
    ? {}
    : { unknown }
}

const decodeEntry = (entry: unknown): PushSubscription | null => {
  if (typeof entry !== 'object' || entry === null) return null
  const e = entry as Record<string, unknown>
  const keys = e['keys'] as Record<string, unknown> | null | undefined
  const kinds = e['kinds'] ?? null
  if (
    !isText(e['endpoint']) ||
    !isText(e['created_on']) ||
    !isText(e['device']) ||
    !isText(keys?.['p256dh']) ||
    !isText(keys?.['auth']) ||
    (kinds !== null && !(Array.isArray(kinds) && kinds.every(isText)))
  )
    return null
  return {
    endpoint: e['endpoint'],
    keys: { p256dh: keys['p256dh'], auth: keys['auth'] },
    created_on: e['created_on'],
    device: e['device'],
    ...(isText(e['timeZone']) &&
      Option.isSome(DateTime.zoneMakeNamed(e['timeZone'])) && {
        timeZone: e['timeZone'],
      }),
    kinds: kinds && withLater(kinds.filter(isKnownKind), e['offered']),
    ...unknownOf(e, kinds ?? []),
  }
}

const parseJson = (text: string): unknown => {
  try {
    return JSON.parse(text)
  } catch {
    return null
  }
}

const parse = (path: string, text: string) => {
  const json = parseJson(text)
  const list = Array.isArray(json) ? json.map(decodeEntry) : [null]
  return list.every((s) => s !== null)
    ? Effect.succeed(list as PushSubscription[])
    : invalid(path)
}

const readFile = (path: string) =>
  Effect.gen(function* () {
    const text = yield* (yield* DataStore).read(path)
    return text === null ? [] : yield* parse(path, text)
  })

const encodeEntry = (s: PushSubscription) => ({
  endpoint: s.endpoint,
  keys: { p256dh: s.keys.p256dh, auth: s.keys.auth },
  created_on: s.created_on,
  device: s.device,
  ...(s.timeZone && { timeZone: s.timeZone }),
  ...s.unknown?.fields,
  // Read back, `kinds` has every later one already.
  ...(s.kinds === null
    ? {}
    : {
        kinds: [...s.kinds, ...(s.unknown?.kinds ?? [])],
        offered: [
          ...NOTIFICATION_KINDS.map(({ name }) => name),
          ...(s.unknown?.offered ?? []),
        ],
      }),
})

const writeFile = (path: string, list: ReadonlyArray<PushSubscription>) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    if (list.length === 0) return yield* store.remove(path)
    yield* store.write(
      path,
      `${JSON.stringify(list.map(encodeEntry), null, 2)}\n`,
    )
  })

/** Fails with `not_found` when the Pessoa has no file. */
const requirePerson = (slug: string) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    yield* store.ready
    if ((yield* store.read(personFile(slug))) === null)
      return yield* engineError('not_found', `não há Pessoa '${slug}'`)
  })

const checkKinds = (kinds: ReadonlyArray<string> | null | undefined) => {
  const known = new Set(NOTIFICATION_KINDS.map((k) => k.name))
  const unknown = (kinds ?? []).filter((k) => !known.has(k))
  return unknown.length === 0
    ? Effect.void
    : engineError(
        'invalid_usage',
        `não há Aviso do tipo ${unknown.map((k) => `'${k}'`).join(', ')}`,
      )
}

/** One store transaction, signed by the caller. */
const write = <A>(
  message: string,
  options: PushWriteOptions,
  use: Effect.Effect<A, EngineError, EngineServices | Run>,
): PushEffect<A> =>
  Effect.gen(function* () {
    const author = yield* authorFor(
      options.author ?? (yield* Owner) ?? undefined,
    )
    return yield* (yield* DataStore).transactionFiles(
      { author, message },
      () => use,
    )
  })

/** Takes the endpoint out of every file but `keep`'s; the Pessoas whose
 * file had it. */
const removeEverywhere = (endpoint: string, keep: string | null) =>
  Effect.gen(function* () {
    const had: string[] = []
    for (const path of yield* (yield* DataStore).list(PUSH_FOLDER)) {
      if (!path.endsWith('.json') || path === keep) continue
      const list = yield* readFile(path)
      const rest = list.filter((s) => s.endpoint !== endpoint)
      if (rest.length === list.length) continue
      yield* writeFile(path, rest)
      had.push(path.slice(PUSH_FOLDER.length + 1, -'.json'.length))
    }
    return had
  })

const subscribed = (
  before: PushSubscription | undefined,
  next: NewPushSubscription,
  today: string,
): PushSubscription => ({
  endpoint: next.endpoint,
  keys: { p256dh: next.keys.p256dh, auth: next.keys.auth },
  created_on: before?.created_on ?? today,
  device: next.device,
  // A page from before #4182 renews without saying it.
  ...((next.timeZone ?? before?.timeZone) && {
    timeZone: next.timeZone ?? before?.timeZone,
  }),
  kinds: next.kinds !== undefined ? next.kinds : (before?.kinds ?? null),
  ...(before?.unknown && { unknown: before.unknown }),
})

/** Subscribes a browser for the Pessoa: the same endpoint replaces hers,
 * and leaves any other Pessoa. */
export const subscribePush = (
  person: string,
  subscription: NewPushSubscription,
  options: PushWriteOptions = {},
): PushEffect<PushSubscription> =>
  Effect.gen(function* () {
    yield* requirePerson(person)
    yield* checkKinds(subscription.kinds)
    if (
      subscription.timeZone !== undefined &&
      Option.isNone(DateTime.zoneMakeNamed(subscription.timeZone))
    )
      return yield* engineError('invalid_usage', 'Fuso horário inválido')
    const { today } = yield* Run
    const path = pushFile(person)
    return yield* write(
      `push subscribe ${person}`,
      options,
      Effect.gen(function* () {
        yield* removeEverywhere(subscription.endpoint, path)
        const list = yield* readFile(path)
        const at = list.findIndex((s) => s.endpoint === subscription.endpoint)
        const entry = subscribed(list[at], subscription, today)
        // Renewal makes this the latest browser for the digest's time zone.
        yield* writeFile(path, [...list.filter((_, i) => i !== at), entry])
        return entry
      }),
    )
  })

/** The Pessoa's Inscrições de aviso, in order of subscription or renewal. */
export const pushSubscriptions = (
  person: string,
): Effect.Effect<ReadonlyArray<PushSubscription>, EngineError, DataStore> =>
  Effect.andThen(requirePerson(person), readFile(pushFile(person)))

/** Takes her browser out; true when she had it. */
export const unsubscribePush = (
  person: string,
  endpoint: string,
  options: PushWriteOptions = {},
): PushEffect<boolean> =>
  Effect.gen(function* () {
    yield* requirePerson(person)
    const path = pushFile(person)
    return yield* write(
      `push unsubscribe ${person}`,
      options,
      Effect.gen(function* () {
        const list = yield* readFile(path)
        const rest = list.filter((s) => s.endpoint !== endpoint)
        if (rest.length !== list.length) yield* writeFile(path, rest)
        return rest.length !== list.length
      }),
    )
  })

/** Sets the Aviso kinds her browser takes; null is every kind. Another
 * Pessoa's endpoint, or none, is `not_found`. */
export const setPushKinds = (
  person: string,
  endpoint: string,
  kinds: ReadonlyArray<string> | null,
  options: PushWriteOptions = {},
): PushEffect<PushSubscription> =>
  Effect.gen(function* () {
    yield* requirePerson(person)
    yield* checkKinds(kinds)
    const path = pushFile(person)
    return yield* write(
      `push kinds ${person}`,
      options,
      Effect.gen(function* () {
        const list = yield* readFile(path)
        const at = list.findIndex((s) => s.endpoint === endpoint)
        if (at === -1)
          return yield* engineError(
            'not_found',
            `${person} não tem essa Inscrição de aviso`,
          )
        const entry = { ...list[at]!, kinds }
        yield* writeFile(path, list.with(at, entry))
        return entry
      }),
    )
  })

/** Drops an endpoint the push service said is gone, from whoever has it;
 * the Pessoas who had it. Signed by the engine unless an author is given. */
export const dropPushSubscription = (
  endpoint: string,
  options: PushWriteOptions = {},
): PushEffect<ReadonlyArray<string>> =>
  write('push drop gone endpoint', options, removeEverywhere(endpoint, null))

// How an Aviso reaches a Pessoa's browsers, for the daily sender (`daily.ts`, #584) and for the Convite, sent at
// once (`invites.ts`, #585): she is marked before the push (`markNotified`), so two runs that overlap still send
// her each Aviso at most once. Her browsers' answers:
//
// - `sent`: done.
// - `gone` (404, 410): the browser dropped the Inscrição; it is deleted.
// - `failed`: logged and counted. When none of her browsers took it, the
//   mark is taken back, so a later run may try again.
//
// A Pessoa with no browser that takes the kind is not marked.

/** What a push service answered for one browser. */
export type PushOutcome = 'sent' | 'gone' | 'failed'

/** Pushes one Aviso to one browser. A rejection counts as `failed`. */
export type NotificationSend = (
  notification: Notification,
  subscription: PushSubscription,
) => Promise<PushOutcome>

/** What a run did: pushes a browser took, browsers dropped as gone,
 * pushes that failed. */
export interface Tally {
  sent: number
  dropped: number
  failed: number
}

/** What the Aviso is about, for the log. */
const subject = (notification: Notification) =>
  notification.target === 'film'
    ? notification.film
    : notification.session === null
      ? notification.tag
      : notification.session

/** One Aviso to every browser of hers that takes its kind. */
const deliver = (
  notification: Notification,
  date: string,
  send: NotificationSend,
  tally: Tally,
) =>
  Effect.gen(function* () {
    const browsers = (yield* pushSubscriptions(notification.person)).filter(
      (s) => takesKind(s, notification.kind),
    )
    if (browsers.length === 0) return
    // One about no Session was remembered by its kind (the Chegou, the Falha).
    const mark =
      notification.session === null
        ? null
        : {
            kind: notification.kind,
            session: notification.session,
            person: notification.person,
          }
    if (mark !== null && !(yield* markNotified({ ...mark, date }))) return
    let reached = false
    let failed = false
    for (const browser of browsers) {
      const outcome = yield* Effect.promise(() =>
        send(notification, browser).catch((): PushOutcome => 'failed'),
      )
      if (outcome === 'sent') {
        reached = true
        tally.sent++
      } else if (outcome === 'gone') {
        yield* dropPushSubscription(browser.endpoint)
        tally.dropped++
      } else {
        failed = true
        tally.failed++
        yield* Effect.logWarning(
          `notifications: ${notification.kind} for ${notification.person} in ${subject(notification)} failed on ${browser.device}`,
        )
      }
    }
    if (!reached && failed && mark !== null) yield* unmarkNotified(mark)
  })

/** Each Aviso, marked on `date`, to her browsers; one that fails on the
 * way counts as failed and the others still go. */
const deliverAll = (
  notifications: ReadonlyArray<Notification>,
  date: string,
  send: NotificationSend,
  tally: Tally,
) =>
  Effect.forEach(
    notifications,
    (notification) =>
      deliver(notification, date, send, tally).pipe(
        Effect.catchCause((cause) =>
          Effect.andThen(
            Effect.sync(() => tally.failed++),
            Effect.logError(
              `notifications: ${notification.kind} for ${notification.person} in ${subject(notification)}`,
              cause,
            ),
          ),
        ),
      ),
    { discard: true },
  )

// The daily sender (#584, map #457): every day at 12:00 in São Paulo, in the app's own process, every Aviso kind's
// due list (`kinds/`) goes to the Pessoa's Inscrições de aviso that take the kind. The app gives the push itself
// (`send`, the web push of `frontend/src/platform/web-push.ts`); the engine decides who gets what and remembers it.
//
// The day's run is claimed first, in one store transaction (`notifications/last-run.json`): a second run that day,
// from a restart or from the other container of a blue-green switch, sends nothing. Each Aviso then goes as
// `deliver.ts` says: a failed one is not retried that day, and when none of her browsers took it the next day's run
// tries again, while the kind still has her due (the Lembrete, until D+3). The file keeps the last run (when, how
// many sent, dropped and failed), which Operações shows.

/** The hour of the day the Avisos go, in São Paulo. */
const SENDING_HOUR = 12

const LAST_RUN = 'notifications/last-run.json'

/** One day's run, as Operações shows it. */
export interface NotificationRun {
  /** The day (`Today`). */
  readonly date: string
  /** When it began and ended (ISO 8601); `finished_at` is null while it
   * runs, or when it stopped halfway. */
  readonly started_at: string
  readonly finished_at: string | null
  /** Pushes a browser took. */
  readonly sent: number
  /** Browsers dropped as gone. */
  readonly dropped: number
  /** Pushes that failed. */
  readonly failed: number
}

/** Milliseconds from `now` to the next 12:00 in São Paulo (at 12:00
 * sharp, the next day's). */
export const notificationDelay = (now: number): number => {
  const here = DateTime.makeZonedUnsafe(now, { timeZone: TIME_ZONE })
  let next = DateTime.setParts(here, {
    hour: SENDING_HOUR,
    minute: 0,
    second: 0,
    millisecond: 0,
  })
  if (DateTime.toEpochMillis(next) <= now)
    next = DateTime.add(next, { days: 1 })
  return DateTime.toEpochMillis(next) - now
}

const isRun = (value: unknown): value is NotificationRun => {
  if (typeof value !== 'object' || value === null) return false
  const r = value as Record<string, unknown>
  return (
    typeof r['date'] === 'string' &&
    typeof r['started_at'] === 'string' &&
    (r['finished_at'] === null || typeof r['finished_at'] === 'string') &&
    ['sent', 'dropped', 'failed'].every((k) => typeof r[k] === 'number')
  )
}

const parseRun = (text: string): NotificationRun | null => {
  try {
    const json: unknown = JSON.parse(text)
    return isRun(json) ? json : null
  } catch {
    return null
  }
}

const readRun = Effect.gen(function* () {
  const text = yield* (yield* DataStore).read(LAST_RUN)
  return text === null ? null : parseRun(text)
})

const writeRun = (message: string, run: NotificationRun) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    yield* store.transactionFiles({ author: ENGINE_AUTHOR, message }, () =>
      store.write(LAST_RUN, `${JSON.stringify(run, null, 2)}\n`),
    )
  })

/** The last day's run, or null before the first. */
export const lastNotificationRun: Effect.Effect<
  NotificationRun | null,
  never,
  DataStore
> = Effect.orElseSucceed(readRun, () => null)

const nowIso = Effect.map(Clock.currentTimeMillis, (now) =>
  new Date(now).toISOString(),
)

/** Claims `date`'s run; null when it was already claimed. */
const claimDay = (date: string) =>
  Effect.gen(function* () {
    const store = yield* DataStore
    const started = yield* nowIso
    return yield* store.transactionFiles(
      { author: ENGINE_AUTHOR, message: `notifications ${date}` },
      () =>
        Effect.gen(function* () {
          const last = yield* readRun
          if (last?.date === date) return null
          const run: NotificationRun = {
            date,
            started_at: started,
            finished_at: null,
            sent: 0,
            dropped: 0,
            failed: 0,
          }
          yield* store.write(LAST_RUN, `${JSON.stringify(run, null, 2)}\n`)
          return run
        }),
    )
  })

/** Today's run, once: every kind's due Avisos to the browsers that take
 * them; null when today's run was already claimed. See the header. */
export const sendDueNotifications = (
  send: NotificationSend,
): Effect.Effect<NotificationRun | null, never, EngineServices | Run> =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const claimed = yield* claimDay(today)
    if (claimed === null) return null
    const tally: Tally = { sent: 0, dropped: 0, failed: 0 }
    for (const kind of NOTIFICATION_KINDS)
      yield* deliverAll(yield* kind.due(today), today, send, tally)
    const run = { ...claimed, ...tally, finished_at: yield* nowIso }
    yield* writeRun(`notifications ${today}: ${tally.sent} sent`, run)
    return run
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.as(Effect.logError('notifications: run failed', cause), null),
    ),
  )

/** One run in a request of its own (its own `Run.today`), reported. */
const runOnce = (
  send: NotificationSend,
  report: (run: NotificationRun | null) => void,
) =>
  sendDueNotifications(send).pipe(
    // Shared with the caller otherwise, whose day is the app's start.
    Effect.provide(Run.layer, { local: true }),
    Effect.flatMap((run) => Effect.sync(() => report(run))),
  )

/** The sender of the process, forever: once at start-up when it is past
 * 12:00 (today's run, unless claimed), then every day at 12:00. Each run
 * goes to `report`; null is a run that found the day already claimed. */
export const notificationSchedule = (
  send: NotificationSend,
  report: (run: NotificationRun | null) => void,
): Effect.Effect<never, never, EngineServices | Run> =>
  Effect.gen(function* () {
    const now = yield* Clock.currentTimeMillis
    const here = DateTime.makeZonedUnsafe(now, { timeZone: TIME_ZONE })
    if (DateTime.getPart(here, 'hour') >= SENDING_HOUR)
      yield* runOnce(send, report)
    return yield* Effect.forever(
      Effect.gen(function* () {
        const at = yield* Clock.currentTimeMillis
        yield* Effect.sleep(Duration.millis(notificationDelay(at)))
        yield* runOnce(send, report)
      }),
    )
  })

/** The Avisos of `kind` due today (the request's `Run.today`). */
export const dueNotifications = (kind: string) =>
  Effect.gen(function* () {
    const { today } = yield* Run
    return yield* (yield* notificationKind(kind)).due(today)
  })

// Avisos sent as soon as they are due, by the app and off the request path. It never fails: what goes wrong is
// logged.

/** Sends what is `due` now to the browsers that take it; null when it could
 * not be worked out. */
const sendAtOnce = (
  about: string,
  due: ReturnType<NotificationKind['due']>,
  send: NotificationSend,
): Effect.Effect<Tally | null, never, EngineServices | Run> =>
  Effect.gen(function* () {
    const { today } = yield* Run
    const tally: Tally = { sent: 0, dropped: 0, failed: 0 }
    yield* deliverAll(yield* due, today, send, tally)
    return tally
  }).pipe(
    Effect.catchCause((cause) =>
      Effect.as(Effect.logError(`notifications: ${about}`, cause), null),
    ),
  )

/** The Convites Session `session` owes (#585), right after the commit that
 * opened it or changed its Presentes; the Session stays as it was. */
export const sendSessionInvites = (session: string, send: NotificationSend) =>
  sendAtOnce(`invites of ${session}`, sessionInvites(session), send)

/** Tells who was put in a Casa and does not know it yet (#3671). */
export const sendNewcomers = (send: NotificationSend) =>
  sendAtOnce('newcomers', dueNewcomers, send)

/** Tells the admins what `keepFailureReport` said is news (#2927). */
export const sendFailureNews = (news: FailureNews, send: NotificationSend) =>
  sendAtOnce(
    `failure ${news.failure}`,
    Effect.map(readPeople, (people) =>
      people
        .filter((person) => person.admin)
        .map((person) => failureNotification(news, person.slug)),
    ),
    send,
  )

/** Tells the admins that Casa `household` asked for the Chave do Finder
 * (#4022). */
export const sendPlatformKeyRequest = (
  household: string,
  send: NotificationSend,
) => sendAtOnce('key request', keyRequestNotifications(household), send)

import type { StatsKind } from '@filmes/finder/stats-kind'
import { STATS_KINDS } from '@filmes/finder/stats-page'
import { kindSides } from '@filmes/finder/kind-choices'
import { finderImport } from './finder-import'
import { randomBytes } from 'node:crypto'
import { openedProfile } from '../../server/administration'
import {
  readHouseholdPeriod,
  readReview,
  readPersonalStats,
  personalStatsOf,
} from './finder-personal-stats'
import { readStatsPart, visibleTo } from './finder-stats'
import {
  correctEpisode,
  accountIdByEmail,
  accountLogin,
  personStats,
  type Engine,
  type ErrorOutput,
  personByLoginSlug,
} from '@filmes/engine'
import { SOCIAL_READERS, isDiaryCursor, runSocialAction } from './finder-social'
import { cursorsOf } from './finder-cursors'
import {
  invalid,
  unavailable,
  LIST_ID,
  reply as json,
  viewRefusal,
} from './app-reply'
import { historyPage, ownProfilePage, profilePage, publicList } from './lists'
import {
  deviceProfile,
  withinLimit,
  type DeviceProfile,
} from './device-profile'
import { logEngineError } from './engine-log'

/** A paired TV's operation: its Casa token and the body it posted. */
type Play = (
  engine: Engine,
  token: string,
  body: Record<string, unknown>,
) => Promise<Response>

/** One operation of the profile the TV shows. `engine` is the site's own, for
 * what is not of her: her Conta behind the profile; `token`, the device's, for
 * what the engine answers of its Casa. */
type Shown = (
  profile: DeviceProfile,
  body: Record<string, unknown>,
  engine: Engine,
  token: string,
) => Promise<Response>

const denied = () => json({ error: 'forbidden' }, 403)

/** Her Conta, behind the profile the TV shows: null for a profile without
 * one, or the answer of an engine that cannot say. */
async function accountOf(
  engine: Engine,
  person: string,
): Promise<string | null | Response> {
  const failed = (outcome: { output: ErrorOutput }) => {
    logEngineError(outcome)
    return unavailable()
  }
  // Never the pairing owner's or a keeper's for a profile without a Conta.
  const login = await engine.run(personByLoginSlug(person))
  if (login.exitCode !== 0) return failed(login)
  if (!login.output) return null
  const found = await engine.run(accountIdByEmail(login.output.email))
  if (found.exitCode !== 0) return failed(found)
  if (!found.output) return null
  const self = await engine.run(accountLogin(found.output))
  if (self.exitCode !== 0) return failed(self)
  return self.output?.person === person ? found.output : null
}

const onlySelf = (selected: string[], person: string) =>
  selected.length === 1 && selected[0] === person

/** What a profile without a Conta reads: only its own history. */
async function ownStats(
  { as, owner: { person, name } }: DeviceProfile,
  selected: string[],
  year: number | null,
  review: ReviewAsked,
) {
  if (!onlySelf(selected, person)) return denied()
  if (review && year !== null)
    return periodReply(
      await readReview(as, null, person, year, name, review.kind),
    )
  const result = await as.run(
    personStats({ person, period: year === null ? 'all' : { year } }),
  )
  return result.exitCode === 0
    ? json({
        ...personalStatsOf(result.output, year),
        name,
        selected: [person],
      })
    : unavailable()
}

/** The profile's Estatísticas as the site's page has them (#3195): with a
 * Conta, of whom it may see in the Casa; without one, only its own. */
async function wholeStats(
  { as, owner: { person, name }, unlocked, household }: DeviceProfile,
  account: boolean,
  query: object,
) {
  const people = account
    ? await visibleTo(as, unlocked)
    : [{ slug: person, name }]
  const part =
    people &&
    (await readStatsPart(
      { engine: as, self: person, people, household, account },
      { ...query },
    ))
  return part === 'invalid' ? invalid() : periodReply(part)
}

function validSelection(people: unknown): people is string[] {
  return (
    Array.isArray(people) &&
    people.length > 0 &&
    people.every((p) => typeof p === 'string')
  )
}

function validYear(year: unknown): year is number | null {
  return (
    year === null || (typeof year === 'number' && /^\d{4}$/.test(String(year)))
  )
}

type ReviewAsked = { readonly kind: StatsKind | null } | null

/** The Retrospectiva asked for, with the kind it tells (#3323); an app from
 * before says none. Null for none, undefined for what no app sends. */
function reviewAsked(annual: unknown, kind: unknown): ReviewAsked | undefined {
  if (annual === false) return null
  if (annual !== true) return undefined
  if (kind === null) return { kind }
  const found = STATS_KINDS.find((one) => one.kind === kind)
  return found && { kind: found.kind }
}

/** The year and the Retrospectiva asked for; null for no such period. */
function periodAsked(year: unknown, annual: unknown, kind: unknown) {
  const review = reviewAsked(annual, kind)
  if (!validYear(year) || review === undefined) return null
  return review && year === null ? null : { year, review }
}

async function pairedPeriod(
  { as, owner: { person }, household: paired, unlocked }: DeviceProfile,
  selected: string[],
  household: unknown,
  year: number | null,
  review: boolean,
) {
  if (household !== paired || !onlySelf(selected, person)) return denied()
  return periodReply(
    await readHouseholdPeriod(as, person, household, year, review, unlocked),
  )
}

function periodReply(stats: object | 'unknown' | null) {
  if (stats === 'unknown') return denied()
  return stats ? json(stats) : unavailable()
}

/** The people and the period asked for, or the refusal. */
function statsAsked(
  { people, year = null, review = false, kind = null }: Record<string, unknown>,
  unlocked: ReadonlySet<string>,
) {
  const period = periodAsked(year, review, kind)
  if (!validSelection(people) || !period) return invalid()
  if (people.some((p) => !unlocked.has(p))) return denied()
  return { ...period, selected: [...new Set(people)] }
}

const stats: Shown = async (profile, body, engine) => {
  const asked = statsAsked(body, profile.unlocked)
  if (asked instanceof Response) return asked
  const account = await accountOf(engine, profile.owner.person)
  if (account instanceof Response) return account
  const { query } = body
  return query && typeof query === 'object'
    ? wholeStats(profile, account !== null, query)
    : periodStats(profile, account !== null, asked, body.household)
}

async function periodStats(
  profile: DeviceProfile,
  account: boolean,
  { selected, year, review }: Exclude<ReturnType<typeof statsAsked>, Response>,
  household: unknown,
) {
  if (!account)
    return household === undefined
      ? ownStats(profile, selected, year, review)
      : denied()
  if (household !== undefined)
    return pairedPeriod(profile, selected, household, year, review !== null)
  return periodReply(
    await readPersonalStats(
      profile.as,
      profile.owner.person,
      year,
      selected.join(','),
      profile.unlocked,
      review,
      profile.household,
    ),
  )
}

function validListOwner(
  owner: unknown,
  shown: string,
  viewer: string | null,
): owner is string {
  return (
    (viewer !== null || owner === shown) &&
    typeof owner === 'string' &&
    /^[\w.-]{1,64}$/.test(owner)
  )
}

// Cursors belong to this server process and are bound to the selected account.
let cursorKey: Uint8Array | undefined
/** What the TV does in Amigos as the profile it shows. */
const TV_ACTIONS = [
  'seguir',
  'curtir',
  'comentar',
  'comentario-apagar',
  'bloquear',
  'convite-criar',
  'convite-cancelar',
] as const
const isTvAction = (path: unknown): path is (typeof TV_ACTIONS)[number] =>
  TV_ACTIONS.some((action) => action === path)

const friends: Shown = async (
  { as, owner },
  { op, path, query, body },
  engine,
) => {
  const account = await accountOf(engine, owner.person)
  if (account instanceof Response) return account
  if (!account) return withoutConta({ as, owner }, { op, path, query })
  if (op === 'agir' && isTvAction(path))
    // The Casa's TV is anyone's in the room: her Perfil opens from her Conta.
    return runSocialAction(
      path,
      path === 'convite-criar' ? { open: false } : body,
      as,
      owner,
    )
  return op === 'ler'
    ? readFriends(path, query, { as, owner }, account)
    : invalid()
}

/** Amigos is for a Conta; the public Resenhas on a title's page are for
 * whoever opens it, a child's profile too (#3832). */
function withoutConta(
  profile: Pick<DeviceProfile, 'as' | 'owner'>,
  { op, path, query }: Record<string, unknown>,
) {
  const ofTitle =
    path === 'resenhas' && friendsUrl(query)?.searchParams.has('id')
  return op === 'ler' && ofTitle
    ? readFriends(path, query, profile, `perfil:${profile.owner.person}`)
    : denied()
}

async function readFriends(
  path: unknown,
  query: unknown,
  { as, owner }: Pick<DeviceProfile, 'as' | 'owner'>,
  account: string,
) {
  const url = friendsUrl(query)
  if (!url || !isSocialReader(path)) return invalid()
  cursorKey ??= randomBytes(32)
  return SOCIAL_READERS[path](url, as, {
    account,
    owner,
    ...cursorsOf(cursorKey, account),
  })
}

function isSocialReader(path: unknown): path is keyof typeof SOCIAL_READERS {
  return typeof path === 'string' && Object.hasOwn(SOCIAL_READERS, path)
}

function friendsUrl(query: unknown) {
  const url = new URL('https://finder.invalid/')
  if (query !== undefined) {
    if (!query || typeof query !== 'object' || Array.isArray(query)) return null
    for (const [key, value] of Object.entries(query)) {
      if (typeof value !== 'string') return null
      url.searchParams.set(key, value)
    }
  }
  return url
}

/** What each one asks for that may be a title, nested or not. */
const askedOf = ({ query, body, ...rest }: Record<string, unknown>) => ({
  ...rest,
  ...(typeof query === 'object' ? query : undefined),
  ...(typeof body === 'object' ? body : undefined),
})

/** `shown` for the profile the TV has open, within a child's limit: every
 * operation here goes through it. */
export const forProfile =
  (shown: Shown): Play =>
  async (engine, token, body) => {
    const profile = await deviceProfile(engine, token, body.person)
    return profile instanceof Response
      ? profile
      : withinLimit(profile, askedOf(body), () =>
          shown(profile, body, engine, token),
        )
  }

/** Only the preview uses follower visibility. Personal shortcuts and statistics require unlocked profiles. */
export const TV_SOCIAL = {
  importar: forProfile(({ as, owner }, body) => finderImport(as, owner, body)),
  estatisticas: forProfile(stats),
  'lista-criar': forProfile(({ as, owner }, body) =>
    runSocialAction('lista-criar', body, as, owner),
  ),
  'lista-salvar': forProfile(({ as, owner }, { list }) =>
    runSocialAction('lista-salvar', list, as, owner),
  ),
  'desmarcar-episodio': forProfile(
    async ({ as, owner: { person } }, { episode }) => {
      if (typeof episode !== 'string' || !/^tt[0-9]+$/.test(episode))
        return invalid()
      const result = await as.run(correctEpisode({ person, episode }))
      return result.exitCode === 0 ? json({ ok: true }) : denied()
    },
  ),
  perfil: forProfile(async ({ as, owner: { person } }, { personal }) => {
    const view = personal === true ? 'self' : 'follower'
    const [profile, history] = await Promise.all([
      view === 'self'
        ? ownProfilePage(as, person)
        : profilePage(as, person, person, view),
      historyPage(as, person, person, undefined, view, true),
    ])
    return (
      viewRefusal(profile) ?? viewRefusal(history) ?? json({ profile, history })
    )
  }),
  'meu-perfil': forProfile(openedProfile),
  /** A page of her Diário after `before`, or, with `entry`, the edit or the removal of one (#2983). */
  diario: forProfile(async ({ as, owner }, body) => {
    const { personal, before, entry } = body
    if (entry !== undefined) return runSocialAction('diario', entry, as, owner)
    if (!isDiaryCursor(before)) return invalid()
    const page = await historyPage(
      as,
      owner.person,
      owner.person,
      before,
      personal === true ? 'self' : 'follower',
      true,
      kindSides(body),
    )
    return viewRefusal(page) ?? json(page)
  }),
  amigos: forProfile(friends),
  lista: forProfile(
    async ({ as, owner: { person } }, { id, personal, owner = person }) => {
      if (typeof id !== 'string' || !LIST_ID.test(id)) return invalid()
      const viewer = personal === true ? person : null
      if (!validListOwner(owner, person, viewer)) return invalid()
      const list = await publicList(as, owner, id, viewer)
      return viewRefusal(list) ?? json(list)
    },
  ),
} satisfies Record<string, Play>

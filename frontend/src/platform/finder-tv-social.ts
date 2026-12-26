import type { StatsKind } from '@filmes/finder/stats-kind'
import { STATS_KINDS } from '@filmes/finder/stats-page'
import { kindSides } from '@filmes/finder/kind-choices'
import { finderImport } from './finder-import'
import { randomBytes } from 'node:crypto'
import {
  readHouseholdPeriod,
  readReview,
  readPersonalStats,
  personalStatsOf,
} from './finder-personal-stats'
import { readStatsPart, visibleTo } from './finder-stats'
import { editTvDiary, isDiaryCursor, writeTvList } from './finder-social'
import {
  correctEpisode,
  accountIdByEmail,
  accountLogin,
  resolvePerson,
  personStats,
  tvProfiles,
  type Engine,
  personByLoginSlug,
} from '@filmes/engine'
import { SOCIAL_READERS, runSocialAction } from './finder-social'
import { asHolder, cursorsOf } from './finder-cursors'
import {
  invalid,
  unavailable,
  LIST_ID,
  reply as json,
  viewRefusal,
} from './app-reply'
import { historyPage, ownProfilePage, profilePage, publicList } from './lists'
import { withinChild } from './child-profile'

/** A paired TV's operation: its Casa token and the body it posted. */
type Play = (
  engine: Engine,
  token: string,
  body: Record<string, unknown>,
) => Promise<Response>

/** The Casa's profile the TV may show, or the answer that refuses it: a
 * profile outside the Casa is a bad request, a locked one waits for its PIN. */
async function shownProfile(
  engine: Engine,
  token: string,
  person: unknown,
): Promise<string | Response> {
  if (typeof person !== 'string') return json({ error: 'invalid_request' }, 400)
  const access = await engine.run(tvProfiles(token))
  if (access.exitCode !== 0)
    return json(
      { error: 'unauthorized' },
      access.output.error.code === 'invalid_usage' ? 400 : 401,
    )
  const profile = access.output.profiles.find((p) => p.person === person)
  if (!profile) return json({ error: 'invalid_request' }, 400)
  if (profile.locked) return new Response(null, { status: 403 })
  return person
}

type Unlocked = { person: string; unlocked: Set<string>; household: string }

async function unlockedProfiles(
  engine: Engine,
  token: string,
  person: unknown,
  people: string[],
): Promise<Unlocked | Response> {
  const access = await engine.run(tvProfiles(token))
  if (access.exitCode !== 0) return json({ error: 'unauthorized' }, 401)
  const unlocked = new Set(
    access.output.profiles.filter((p) => !p.locked).map((p) => p.person),
  )
  if (
    typeof person !== 'string' ||
    !unlocked.has(person) ||
    people.some((p) => !unlocked.has(p))
  )
    return new Response(null, { status: 403 })

  return { person, unlocked, household: access.output.household }
}

async function profileEngine(
  engine: Engine,
  person: string,
  email: string | null | undefined,
): Promise<Engine | null> {
  if (!email) return null
  const found = await engine.run(accountIdByEmail(email))
  if (found.exitCode !== 0 || !found.output) return null
  const account = found.output
  const login = await engine.run(accountLogin(account))
  if (login.exitCode !== 0 || login.output?.person !== person) return null
  return {
    run: (effect, options) =>
      engine.run(effect, { ...options, account, owner: person }),
    dispose: engine.dispose,
  }
}

const onlySelf = (selected: string[], person: string) =>
  selected.length === 1 && selected[0] === person

async function ownStats(
  engine: Engine,
  person: string,
  name: string,
  selected: string[],
  year: number | null,
  review: ReviewAsked,
) {
  // A profile without a Conta can read only its own history.
  if (!onlySelf(selected, person)) return new Response(null, { status: 403 })
  if (review && year !== null)
    return periodReply(
      await readReview(engine, null, person, year, name, review.kind),
    )
  const result = await engine.run(
    personStats({ person, period: year === null ? 'all' : { year } }),
    { owner: person },
  )
  return result.exitCode === 0
    ? json({
        ...personalStatsOf(result.output, year),
        name,
        selected: [person],
      })
    : json({ error: 'unavailable' }, 503)
}

async function resolvedProfile(engine: Engine, person: string) {
  const found = await engine.run(resolvePerson(person))
  return found.exitCode === 0 && found.output.slug === person
    ? found.output
    : null
}

/** The profile's Estatísticas as the site's page has them (#3195): with a
 * Conta, of whom it may see in the Casa; without one, only its own. */
async function wholeStats(
  engine: Engine,
  scoped: Engine | null,
  { person, unlocked, household }: Unlocked,
  name: string,
  query: object,
) {
  const people = scoped
    ? await visibleTo(scoped, unlocked)
    : [{ slug: person, name }]
  const part =
    people &&
    (await readStatsPart(
      {
        engine: scoped ?? {
          run: (effect, options) =>
            engine.run(effect, { ...options, owner: person }),
          dispose: engine.dispose,
        },
        self: person,
        people,
        household,
        account: scoped !== null,
      },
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
  scoped: Engine | null,
  access: Unlocked,
  selected: string[],
  household: unknown,
  year: number | null,
  review: boolean,
) {
  if (
    !scoped ||
    household !== access.household ||
    !onlySelf(selected, access.person)
  )
    return new Response(null, { status: 403 })
  return periodReply(
    await readHouseholdPeriod(
      scoped,
      access.person,
      household,
      year,
      review,
      access.unlocked,
    ),
  )
}

function periodReply(stats: object | 'unknown' | null) {
  if (stats === 'unknown') return new Response(null, { status: 403 })
  return stats ? json(stats) : json({ error: 'unavailable' }, 503)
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

const answer = viewRefusal

// Cursors belong to this server process and are bound to the selected account.
let cursorKey: Uint8Array | undefined
const denied = () => json({ error: 'forbidden' }, 403)

/** What the TV does in Amigos as the profile it shows. */
const TV_ACTIONS = [
  'seguir',
  'bloquear',
  'convite-criar',
  'convite-cancelar',
] as const
const isTvAction = (path: unknown): path is (typeof TV_ACTIONS)[number] =>
  TV_ACTIONS.some((action) => action === path)

async function friends(
  engine: Engine,
  token: string,
  { person, op, path, query, body }: Record<string, unknown>,
) {
  const shown = await shownProfile(engine, token, person)
  if (typeof shown !== 'string') return shown
  const caller = await friendsCaller(engine, shown)
  if (caller instanceof Response) return caller
  const as = asHolder(engine, caller)
  if (op === 'agir' && isTvAction(path))
    // The Casa's TV is anyone's in the room: her Perfil opens from her Conta.
    return runSocialAction(
      path,
      path === 'convite-criar' ? { open: false } : body,
      as,
      caller.owner,
    )
  if (op !== 'ler' || !isSocialReader(path)) return invalid()
  const url = friendsUrl(query)
  if (!url) return invalid()
  return SOCIAL_READERS[path](url, as, caller)
}

async function friendsCaller(engine: Engine, shown: string) {
  // Never borrow the pairing owner or a keeper for an accountless profile.
  const login = await engine.run(personByLoginSlug(shown))
  if (login.exitCode !== 0) return unavailable()
  if (!login.output) return denied()
  const found = await engine.run(accountIdByEmail(login.output.email))
  if (found.exitCode !== 0) return unavailable()
  const account = found.output
  if (!account) return denied()
  const self = await engine.run(accountLogin(account))
  if (self.exitCode !== 0) return unavailable()
  if (self.output?.person !== shown) return denied()
  cursorKey ??= randomBytes(32)
  return {
    account,
    owner: self.output,
    ...cursorsOf(cursorKey, account),
  }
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

/** The page of `person`, without what is over a child's limit (#3680). */
const within = async (engine: Engine, person: string, page: unknown) =>
  json(
    await withinChild(
      engine,
      { person, borrowed: true },
      null,
      async () => page,
    ),
  )

/** Only the preview uses follower visibility. Personal shortcuts and statistics require unlocked profiles. */
export const TV_SOCIAL = {
  importar: async (engine, token, body) => {
    const shown = await shownProfile(engine, token, body.person)
    if (typeof shown !== 'string') return shown
    return finderImport(engine, { person: shown, name: shown, email: '' }, body)
  },
  estatisticas: async (
    engine,
    token,
    {
      person: active,
      people,
      year: when = null,
      review: annual = false,
      household,
      query,
      kind = null,
    },
  ) => {
    const period = periodAsked(when, annual, kind)
    if (!validSelection(people) || !period)
      return json({ error: 'invalid_request' }, 400)
    const { year, review } = period
    const access = await unlockedProfiles(engine, token, active, people)
    if (access instanceof Response) return access
    const { person, unlocked } = access
    const selected = [...new Set(people)]
    const viewer = await resolvedProfile(engine, person)
    if (!viewer) return new Response(null, { status: 403 })
    const scoped = await profileEngine(engine, person, viewer.email)
    if (query && typeof query === 'object')
      return wholeStats(engine, scoped, access, viewer.name, query)
    if (household !== undefined)
      return pairedPeriod(
        scoped,
        access,
        selected,
        household,
        year,
        review !== null,
      )
    if (scoped)
      return periodReply(
        await readPersonalStats(
          scoped,
          person,
          year,
          selected.join(','),
          unlocked,
          review,
          access.household,
        ),
      )
    return ownStats(engine, person, viewer.name, selected, year, review)
  },
  'lista-criar': async (engine, token, body) => {
    const person = await shownProfile(engine, token, body.person)
    return typeof person === 'string'
      ? writeTvList(engine, person, 'lista-criar', body)
      : person
  },
  'lista-salvar': async (engine, token, { person, list }) => {
    const shown = await shownProfile(engine, token, person)
    if (typeof shown !== 'string') return shown
    if (!list || typeof list !== 'object')
      return json({ error: 'invalid_request' }, 400)
    return writeTvList(
      engine,
      shown,
      'lista-salvar',
      list as Record<string, unknown>,
    )
  },

  'desmarcar-episodio': async (engine, token, { person, episode }) => {
    const shown = await shownProfile(engine, token, person)
    if (typeof shown !== 'string') return shown
    if (typeof episode !== 'string' || !/^tt[0-9]+$/.test(episode))
      return json({ error: 'invalid_request' }, 400)
    const result = await engine.run(
      correctEpisode({ person: shown, episode }),
      { owner: shown },
    )
    return result.exitCode === 0
      ? json({ ok: true })
      : new Response(null, { status: 403 })
  },
  perfil: async (engine, token, { person, personal }) => {
    const shown = await shownProfile(engine, token, person)
    if (typeof shown !== 'string') return shown
    const as = personal === true ? 'self' : 'follower'
    const [profile, history] = await Promise.all([
      as === 'self'
        ? ownProfilePage(engine, shown)
        : profilePage(engine, shown, shown, as),
      historyPage(engine, shown, shown, undefined, as, true),
    ])
    if (profile === null || profile === 'unknown')
      return answer(profile) ?? unavailable()
    return (
      answer(history) ?? (await within(engine, shown, { profile, history }))
    )
  },
  /** A page of her Diário after `before`, or, with `entry`, the edit or the removal of one (#2983). */
  diario: async (engine, token, body) => {
    const { person, personal, before, entry } = body
    const shown = await shownProfile(engine, token, person)
    if (typeof shown !== 'string') return shown
    if (entry !== undefined)
      return entry && typeof entry === 'object'
        ? editTvDiary(engine, shown, entry as Record<string, unknown>)
        : invalid()
    if (!isDiaryCursor(before)) return invalid()
    const as = personal === true ? 'self' : 'follower'
    const page = await historyPage(
      engine,
      shown,
      shown,
      before,
      as,
      true,
      kindSides(body),
    )
    return answer(page) ?? within(engine, shown, page)
  },
  amigos: friends,
  lista: async (engine, token, { person, id, personal, owner = person }) => {
    if (typeof id !== 'string' || !LIST_ID.test(id))
      return json({ error: 'invalid_request' }, 400)
    const shown = await shownProfile(engine, token, person)
    if (typeof shown !== 'string') return shown
    const viewer = personal === true ? shown : null
    if (!validListOwner(owner, shown, viewer))
      return json({ error: 'invalid_request' }, 400)
    const list = await publicList(engine, owner, id, viewer)
    return answer(list) ?? within(engine, shown, list)
  },
} satisfies Record<string, Play>

import { nameBiography, type Engine, type Outcome } from '@filmes/engine'
import { kindsHeld } from '@filmes/engine/title-word'
import {
  isNameId,
  type NameAnswer,
  type NameHeader,
} from '@filmes/finder/name-page'
import { nameGridSearch } from '@filmes/finder/name-search'
import { nameTitles, roleParam } from '#/content/name-grid'
import { bornLine, NAME_PAGE, nameCounts, nameWeights } from '#/ui/name-words'
import { reply } from './app-reply'
import { granted, pageReply } from './app-title'
import { object } from './is-object'
import { strings } from './is-strings'
import { nameCards, namePageFor, permitted } from './name-page'

// The page of a person in the app (#4518), from the read of the site's `/nome/<id>`: `titulo` with `part: 'name'`, and
// `'biography'` for the whole of it. Under `titulo`, an action every APK out there may send. Unlike the other parts it
// asks for no title: a link of the site opens the page too. Only what everyone watching may see is listed or counted
// (#1957), and someone with no title left is nobody to them. Server only.

/** How many titles come at a time. */
const TITLES = 24

type Log = Parameters<typeof namePageFor>[3]
type Allowed = Parameters<typeof permitted>[1]

type Asked = {
  readonly person: string
  readonly name: string
  readonly attendees?: readonly string[]
}

type NameRead = (
  engine: Engine,
  token: string,
  body: Record<string, unknown>,
  log: Log,
  refused: (outcome: Outcome<never>) => Response,
) => Promise<Response>

/** Who asks for whose page, or null when `body` says neither. */
function askedOf({
  person,
  name,
  attendees,
}: Record<string, unknown>): Asked | null {
  if (typeof person !== 'string' || !isNameId(name)) return null
  if (attendees === undefined) return { person, name }
  return strings(attendees) ? { person, name, attendees } : null
}

/** Her page with the titles `allowed` keeps. */
async function allowedPage(
  engine: Engine,
  { person, name }: Asked,
  allowed: Allowed,
  log: Log,
) {
  // The grant, also for a name that has no title to ask about.
  await allowed([])
  const page = await namePageFor(engine.run, name, person, log)
  return page && page !== 'unknown' ? permitted(page, allowed) : page
}

type Page = Exclude<Awaited<ReturnType<typeof permitted>>, 'unknown'>

function headerOf(page: Page): NameHeader {
  const { person, viewer } = page
  return {
    ...nameCounts(page),
    id: page.id,
    name: page.name,
    photo: person?.photo ?? null,
    born: bornLine(person),
    biography: person?.biography
      ? {
          text: person.biography.text,
          more: person.biography.more,
          language: person.biography.language,
        }
      : null,
    roles: page.roles.map(({ role }) => ({
      key: roleParam(role),
      label: NAME_PAGE.roles[role],
    })),
    kinds: kindsHeld(nameTitles(page)),
    yours: [
      ...(viewer?.statements.map(({ text }) => NAME_PAGE.statement(text)) ??
        []),
      ...nameWeights(page),
    ],
    withPeople: page.withPeople,
    attributions: page.attributions.map(({ text }) => text),
  }
}

const NOBODY: NameAnswer = { page: null, films: [], total: 0, next: null }

/** The page, or what follows its `cursor`. */
const appName: NameRead = async (engine, token, body, log, refused) => {
  const asked = askedOf(body)
  if (!asked) return reply({ error: 'invalid_request' }, 400)
  const { person, attendees } = asked
  const search = nameGridSearch(object(body.filters) ? body.filters : {})
  const from = typeof body.cursor === 'string' ? Number(body.cursor) : 0
  if (!Number.isSafeInteger(from) || from < 0)
    return reply({ error: 'invalid_request' }, 400)
  const answer = await granted(
    engine,
    token,
    person,
    async (allowed): Promise<NameAnswer | null> => {
      const page = await allowedPage(engine, asked, allowed, log)
      if (page === 'unknown') return NOBODY
      if (page === null) return null
      const titles = nameTitles(page, search)
      const end = from + TITLES
      return {
        ...(from === 0 && { page: headerOf(page) }),
        films: await nameCards(engine, person, titles.slice(from, end), log),
        total: titles.length,
        next: end < titles.length ? String(end) : null,
      }
    },
    attendees,
  )
  return pageReply(answer, refused)
}

/** The whole biography (#3837); null when TMDB has none. */
const appBiography: NameRead = async (engine, token, body, log, refused) => {
  const asked = askedOf(body)
  if (!asked) return reply({ error: 'invalid_request' }, 400)
  const answer = await granted(
    engine,
    token,
    asked.person,
    async (allowed) => {
      const page = await allowedPage(engine, asked, allowed, log)
      if (page === null) return null
      if (page === 'unknown') return { biography: null }
      const read = await engine.run(nameBiography({ id: page.id }))
      if (read.exitCode === 0) return { biography: read.output }
      log(read)
      return null
    },
    asked.attendees,
  )
  return pageReply(answer, refused)
}

/** What reads a `titulo` about a person; none for a part of a title. */
export function nameRead(part: unknown): NameRead | undefined {
  if (part === 'name') return appName
  return part === 'biography' ? appBiography : undefined
}

import {
  filmCovers,
  PERSON_ROLES,
  namePage,
  type Engine,
  type NamePage,
} from '@filmes/engine'
import type { Filmography, NameRead } from '@filmes/finder/title-page'
import { nameCardFilmIds, namePreview } from '#/ui/name-preview'
import { nameWeights, roleChoices } from '#/ui/name-words'
import { FIRST_POSTERS, nameTitles } from '#/content/name-grid'
import { titleCards } from './title-cards'
import type { Allowed, Log } from './title-page'

/** The page of name `id` for `viewer`, or the Catálogo's part alone
 * without one (#1633); `unknown` when the Catálogo does not have it, null
 * when the engine failed (logged). */
export async function namePageFor(
  run: Engine['run'],
  id: string,
  viewer: string | null,
  log: Log,
): Promise<NamePage | 'unknown' | null> {
  const outcome =
    viewer === null
      ? await run(namePage({ id }))
      : await run(namePage({ id, viewer }), { owner: viewer })
  if (outcome.exitCode === 0) return outcome.output
  if (outcome.output.error.code === 'unknown_target') return 'unknown'
  log(outcome)
  return null
}

/** Retain every role of each surviving title, including its billing. */
function rolesOf(page: NamePage, ids: ReadonlySet<string>) {
  return page.roles.map(({ role, films }) => ({
    role,
    films: films.filter((f) => ids.has(f.id)),
  }))
}

export async function permitted(
  page: NamePage,
  allowed: Allowed,
): Promise<NamePage | 'unknown'> {
  const ids = nameTitles(page).map((t) => t.id)
  const kept = new Set(await allowed(ids))
  const roles = rolesOf(page, kept).filter((r) => r.films.length)
  if (!roles.length) return 'unknown'
  const visible = new Set(roles.map((r) => r.role))
  const viewer = page.viewer
  return {
    ...page,
    roles,
    withPeople:
      page.withPeople &&
      (page.id.startsWith('tmdb-person-') ||
        PERSON_ROLES.some((role) => visible.has(role))),
    viewer: viewer && {
      ...viewer,
      links: viewer.links.filter((l) => visible.has(l.role)),
    },
  }
}

/** Build the preview and aggregate over permitted titles before windowing.
 * The web filters locally, so it needs every row but only the first covers. */
export async function nameReadFor(
  engine: Engine,
  id: string,
  viewer: string | null,
  log: Log,
  window?: { allowed: Allowed; offset: number; roleFilter?: string },
): Promise<NameRead<NamePage> | 'unknown' | null> {
  const found = await namePageFor(engine.run, id, viewer, log)
  if (!found || found === 'unknown') return found
  const page = window ? await permitted(found, window.allowed) : found
  if (page === 'unknown') return page
  const search = { papel: window?.roleFilter }
  const sorted = nameTitles(page, search)
  const offset = window?.offset ?? 0
  const ids = sorted.slice(offset, offset + FIRST_POSTERS).map((t) => t.id)
  const films = [...new Set([...ids, ...nameCardFilmIds(page)])]
  const read = await engine.run(filmCovers({ films }))
  if (read.exitCode !== 0) log(read)
  const covers = read.exitCode === 0 ? read.output : {}
  return {
    page: window ? { ...page, roles: rolesOf(page, new Set(ids)) } : page,
    covers,
    filters: roleChoices(page, search).map(({ label, on, next }) => ({
      label,
      selected: on,
      next: next.papel,
    })),
    weights: nameWeights(page),
    preview: namePreview(page, covers),
    total: sorted.length,
    size: FIRST_POSTERS,
  }
}

/** The titles of a name as the cards of `person`. */
export const nameCards = (
  engine: Engine,
  person: string,
  titles: ReturnType<typeof nameTitles>,
  log: Log,
) =>
  titles.length
    ? titleCards(
        engine,
        person,
        titles.map((known) => ({
          id: known.id,
          originalTitle: known.originalTitle,
          known,
        })),
        log,
      )
    : []

/** For an app from before her page (#4518), which shows a sheet. The chooser's cards and legacy aliases accompany the common read. */
export async function filmographyFor(
  engine: Engine,
  credit: string,
  person: string,
  offset: number,
  allowed: Allowed,
  log: Log,
  roleFilter?: string,
): Promise<Filmography | 'unknown' | null> {
  const read = await nameReadFor(engine, credit, person, log, {
    allowed,
    offset,
    roleFilter,
  })
  if (!read || read === 'unknown') return read
  const { name, person: info } = read.page
  const titles = await nameCards(engine, person, nameTitles(read.page), log)
  return {
    ...read,
    name,
    photo: info?.photo ?? undefined,
    biography: info?.biography?.text,
    titles,
  }
}

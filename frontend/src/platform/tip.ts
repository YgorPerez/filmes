// The Dica's page (#1179): the choices of each step (the Climas with films
// of their own, her Casas with Serviços, the common services of Brazil)
// and, once she tapped the three, the engine's `tip` for the logged-in
// Dono: one film with its cover and where to watch it. Nothing is written.
// Server only.

import {
  filmCovers,
  listHouseholds,
  readMoods,
  streamingServices,
  tip,
  watchProviders,
  type Engine,
  type FilmReason,
  type Tip,
  type WatchProviders,
} from '@filmes/engine'
import {
  ANY,
  drawnFilms,
  tipWhere,
  type TipSearch,
} from '#/content/tip-address'
import { appEngine } from './engine'
import { serviceChoices, type ServiceChoice } from './only-ours'
import { valueOf } from './sessions'

/** How many services the third step offers, the most common first. */
const COMMON_SERVICES = 12
/** How many of her lines the film carries. */
const LINES = 2

export type TipFilm = {
  id: string
  title: string
  year: number | null
  kind: 'film' | 'show'
  poster: string | null
  /** The Motivo, without wording: the page words it. */
  reason: Pick<FilmReason, 'kind' | 'name'> | null
  /** The first "Por que" lines of hers. */
  lines: string[]
  /** Her Nota prevista, 1 to 10. */
  predicted: number | null
  providers?: WatchProviders
}

/** A draw: the film (null when nothing passed or "Outra" gave them all),
 * how many "Outra" may still give, and the films given before. */
export type TipDraw = { film: TipFilm | null; left: number; after: string[] }

export type TipPage = {
  /** What she tapped, as the address has it and the engine accepted. */
  search: TipSearch
  moods: string[]
  households: { slug: string; name: string; services: ServiceChoice[] }[]
  services: ServiceChoice[]
  /** Null until the three are chosen, or when the engine refused. */
  draw: TipDraw | null
}

type Options = Pick<TipPage, 'moods' | 'households' | 'services'>

async function options(engine: Engine, person: string): Promise<Options> {
  const [moods, casas, listed] = await Promise.all([
    engine.run(readMoods),
    engine.run(listHouseholds({}), { owner: person }),
    engine.run(streamingServices),
  ])
  const offered = listed.exitCode === 0 ? listed.output.services : null
  return {
    moods: (valueOf(moods) ?? [])
      .filter((m) => m.popularity === null)
      .map((m) => m.name),
    households: (casas.exitCode === 0 ? casas.output.households : [])
      .filter((h) => h.services.length > 0)
      .map((h) => ({
        slug: h.household,
        name: h.name,
        services: serviceChoices(h.services, offered),
      })),
    services: (offered ?? []).slice(0, COMMON_SERVICES).map((s) => ({
      id: s.id,
      name: s.name,
      logo: s.logo,
    })),
  }
}

/** The address's choices the page can keep: a Clima or a Casa it does not
 * offer is as if not chosen. */
function accepted(search: TipSearch, offered: Options): TipSearch {
  const where = tipWhere(search.onde)
  const known =
    where === null ||
    'service' in where ||
    offered.households.some((h) => h.slug === where.household)
  return {
    ...search,
    clima:
      search.clima === ANY || offered.moods.includes(search.clima ?? '')
        ? search.clima
        : undefined,
    onde: known ? search.onde : undefined,
  }
}

async function filmOf(
  engine: Engine,
  out: Tip,
  kind: TipFilm['kind'],
): Promise<TipFilm | null> {
  const film = out.film
  if (film === null) return null
  const [covers, offers] = await Promise.all([
    engine.run(filmCovers({ films: [film.id] })),
    engine.run(watchProviders({ film: film.id })),
  ])
  const providers = valueOf(offers)?.watchProviders ?? null
  return {
    id: film.id,
    title: film.title,
    year: film.year,
    kind,
    poster: (valueOf(covers) ?? {})[film.id] ?? null,
    reason:
      out.reason === null
        ? null
        : { kind: out.reason.kind, name: out.reason.name },
    lines: (film.evidence[out.person] ?? [])
      .filter((line) => line.contribution > 0)
      .slice(0, LINES)
      .map((line) => line.text),
    predicted: film.predictedRating?.[out.person]?.value ?? null,
    ...(providers !== null && { providers }),
  }
}

async function draw(
  engine: Engine,
  person: string,
  search: TipSearch,
): Promise<TipDraw | null> {
  const where = tipWhere(search.onde)
  const after = drawnFilms(search)
  const kind = search.tipo === 'serie' ? 'show' : 'film'
  const out = valueOf(
    await engine.run(
      tip({
        person,
        kind,
        after,
        ...(search.clima !== ANY && { mood: search.clima }),
        ...(where !== null &&
          ('service' in where
            ? { services: [where.service] }
            : { household: where.household })),
      }),
      { owner: person },
    ),
  )
  if (out === null) return null
  return { film: await filmOf(engine, out, kind), left: out.left, after }
}

/** The page for `person` at `search`. */
export async function tipPage(
  engine: Engine,
  person: string,
  asked: TipSearch,
): Promise<TipPage> {
  const offered = await options(engine, person)
  const search = accepted(asked, offered)
  const chosen =
    search.tipo !== undefined &&
    search.clima !== undefined &&
    search.onde !== undefined
  return {
    search,
    ...offered,
    draw: chosen ? await draw(engine, person, search) : null,
  }
}

export const appTipPage = (person: string, search: TipSearch) =>
  tipPage(appEngine(), person, search)

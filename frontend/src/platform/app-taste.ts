import type { TasteView } from '@filmes/finder/client'
import { TASTE_WORDS, type TASTE_GROUPS } from '@filmes/finder/taste-words'
import {
  filmCovers,
  personView,
  tvTitles,
  type Engine,
  type Outcome,
  type PersonView,
} from '@filmes/engine'
import { isFilm, tasteView } from './taste-view'
import { reply, missing } from './app-reply'
import { object } from './is-object'
import { favoriteAsk, favoriteTitles } from './favorites'
import {
  compatibilityOf,
  peopleFromEngine,
  type People,
  type Acting,
  type TagGroupChoice,
} from './people'
import { runFilmAction } from './film-action'

const invalid = () => reply({ error: 'invalid_request' }, 400)

type TasteChange = {
  people: People
  owner: Acting
  view: PersonView
  target: string
}

function changeFavorite(
  { people, owner, view, target }: TasteChange,
  favorite: boolean,
) {
  const films = view.favorites.map((f) => f.film)
  if (films.includes(target) === favorite) return
  return people.act(
    owner.person,
    {
      kind: 'favorites',
      films: favorite
        ? [...films, target]
        : films.filter((id) => id !== target),
    },
    owner,
  )
}

const filmIds = (value: unknown) =>
  Array.isArray(value) &&
  value.every(
    (film): film is string => typeof film === 'string' && isFilm(film),
  )
    ? value
    : null

/** A page of the titles she may pick as Favoritos (#3197). */
async function offerFavorites(
  engine: Engine,
  person: string,
  titles: unknown,
  refused: Refused,
) {
  const ask = object(titles) ? favoriteAsk(titles) : null
  if (!ask) return invalid()
  const page = await favoriteTitles(engine, person, ask)
  return page.exitCode === 0 ? reply({ person, ...page.output }) : refused(page)
}

/** Saves her Favoritos, the whole list in its new order: one she did not have must be in `seen`, what she may see. */
async function saveFavorites(
  engine: Engine,
  person: string,
  films: string[],
  seen: readonly string[],
  refused: Refused,
) {
  const view = await engine.run(personView(person))
  if (view.exitCode !== 0) return refused(view)
  const known = new Set([
    ...seen,
    ...view.output.favorites.map(({ film }) => film),
  ])
  if (!films.every((film) => known.has(film))) return missing()
  const saved = await peopleFromEngine(engine).act(
    person,
    { kind: 'favorites', films },
    { person, name: view.output.name, email: '' },
  )
  return saved.exitCode === 0
    ? reply({ person, ok: true })
    : reply({ error: 'refused' }, 409)
}

type Refused = (outcome: Outcome<never>) => Response

/** Her Favoritos (#3197): `titles` asks for a page of what she may pick, and `favorites` saves them. */
async function appFavorites(
  engine: Engine,
  token: string,
  person: string,
  { titles, favorites }: Record<string, unknown>,
  refused: Refused,
) {
  const films = favorites === undefined ? [] : filmIds(favorites)
  if (!films) return invalid()
  const grant = await engine.run(tvTitles(token, person, films))
  if (grant.exitCode !== 0) return refused(grant)
  return favorites === undefined
    ? offerFavorites(engine, person, titles, refused)
    : saveFavorites(engine, person, films, grant.output, refused)
}

/** One place up in her order: the "Subir" of a Finder from before #3197; the first one stays. */
function raiseFavorite({ people, owner, view, target }: TasteChange) {
  const films = view.favorites.map((f) => f.film)
  const place = films.indexOf(target)
  if (place < 1) return
  films.splice(place - 1, 2, target, films[place - 1]!)
  return people.act(owner.person, { kind: 'favorites', films }, owner)
}

function editableRating(view: PersonView, film: string) {
  const rating = view.ratings?.find(
    (r) => r.filmId === film && r.kind === 'rating',
  )
  if (rating && view.seen.some((s) => s.factId === rating.factId)) return rating
}

function isRating(action: unknown): action is number {
  return (
    typeof action === 'number' &&
    Number.isInteger(action) &&
    action >= 1 &&
    action <= 10
  )
}

function changeRating(
  { people, owner, view, target }: TasteChange,
  action: unknown,
) {
  const rating = editableRating(view, target)
  if (action === 'clear') {
    if (!rating) return
    return people.act(
      owner.person,
      { kind: 'edit', what: 'seen', id: rating.factId, rating: null },
      owner,
    )
  }
  if (!isRating(action)) return null
  if (rating && rating.rating * 2 === action) return
  return runFilmAction(
    people,
    owner,
    { kind: 'rate', rating: action, replaces: rating?.factId },
    target,
  )
}

function changeVeto(
  change: TasteChange,
  action: 'veto' | 'unveto',
  groups: TagGroupChoice[],
) {
  const { people, owner, view, target } = change
  const veto = view.vetoes.find((v) => v.target === target)
  if (action === 'unveto') {
    if (!veto) return
    return runFilmAction(
      people,
      owner,
      { kind: 'unveto', id: veto.factId },
      target,
    )
  }
  if (!isFilm(target)) {
    const group = groups.find((g) => g.key === target)
    if (!group) return null
    if (veto) return
    return people.act(
      owner.person,
      { kind: 'veto', target, text: group.label, group: true },
      owner,
    )
  }
  if (veto) return
  return runFilmAction(
    people,
    owner,
    { kind: 'veto', text: 'nunca mais' },
    target,
  )
}

function changeTaste(
  change: TasteChange,
  action: unknown,
  groups: TagGroupChoice[],
) {
  if (action === 'veto' || action === 'unveto')
    return changeVeto(change, action, groups)
  if (!isFilm(change.target)) return null
  if (action === 'favorite' || action === 'unfavorite')
    return changeFavorite(change, action === 'favorite')
  if (action === 'raise') return raiseFavorite(change)
  return changeRating(change, action)
}

export async function appTaste(
  engine: Engine,
  token: string,
  body: Record<string, unknown>,
  refused: (outcome: Outcome<never>) => Response,
) {
  const { person, target, action } = body
  if (typeof person !== 'string') return invalid()
  if (body.titles !== undefined || body.favorites !== undefined)
    return appFavorites(engine, token, person, body, refused)
  if (target !== undefined && (typeof target !== 'string' || !target))
    return invalid()
  if ((target === undefined) !== (action === undefined)) return invalid()
  const film = typeof target === 'string' && isFilm(target) ? target : undefined
  const grant = await engine.run(tvTitles(token, person, film ? [film] : []))
  if (grant.exitCode !== 0) return refused(grant)
  // What she likes is worked out only to be shown.
  let view = await engine.run(
    personView(person, { tasteAnalysis: target === undefined }),
  )
  if (view.exitCode !== 0) return refused(view)
  const people = peopleFromEngine(engine)
  const groups = await people.tagGroups()
  if (groups.exitCode !== 0) return refused(groups)
  if (typeof target === 'string') {
    if (film && !grant.output.includes(film)) return missing()
    const owner = { person, name: view.output.name, email: '' }
    const done = await changeTaste(
      { people, owner, view: view.output, target },
      action,
      groups.output,
    )
    if (done === null) return invalid()
    if (done && done.exitCode !== 0) return reply({ error: 'refused' }, 409)
    view = await engine.run(personView(person))
    if (view.exitCode !== 0) return refused(view)
  }
  const taste = tasteView(view.output, groups.output)
  const said = view.output.stated.flatMap((s) =>
    s.target && isFilm(s.target) ? [s.target] : [],
  )
  const allowed = await engine.run(
    tvTitles(token, person, [...new Set([...taste.films, ...said])]),
  )
  if (allowed.exitCode !== 0) return refused(allowed)
  const items = taste.permitted(allowed.output)
  // A change needs only what it changed.
  if (target !== undefined) return reply(items)
  const [look, posters] = await Promise.all([
    tasteLook(people, view.output, allowed.output),
    tastePosters(engine, items.items),
  ])
  return reply({ ...items, posters, ...look })
}

/** How many of her films come with a poster: a few pages of the list. Past
 * them a row writes the title on its poster's place, and TMDB is not asked for
 * hundreds of films at once. */
const POSTERS = 60

/** The posters of her first films; none when TMDB is out of reach. */
async function tastePosters(engine: Engine, items: TasteView['items']) {
  const films = items.map(({ target }) => target).filter(isFilm)
  if (films.length === 0) return {}
  const covers = await engine.run(
    filmCovers({ films: films.slice(0, POSTERS) }),
  )
  return covers.exitCode === 0 ? covers.output : {}
}

/** What her page says beside the titles (#2985): what she likes, what she said and whom she agrees with. A Relato stays
 * on the site: the Casa's TV would read it out to everyone. */
async function tasteLook(
  people: People,
  view: PersonView,
  allowed: readonly string[],
): Promise<Omit<TasteView, 'items'>> {
  const { person } = view
  const compatibility = await compatibilityOf(people, person, person)
  const seen = new Set(allowed)
  const { tasteAnalysis } = view
  const names = (group: (typeof TASTE_GROUPS)[number]) =>
    (tasteAnalysis?.[group] ?? []).map(({ label }) =>
      group === 'decades' ? TASTE_WORDS.likes.decade(label) : label,
    )
  return {
    ...(tasteAnalysis && {
      likes: {
        genres: names('genres'),
        directors: names('directors'),
        actors: names('actors'),
        decades: names('decades'),
      },
    }),
    said: view.stated
      .filter(({ target }) => !target || !isFilm(target) || seen.has(target))
      .map((s) => ({
        text: TASTE_WORDS.statement(s.text),
        ...(s.target && {
          about: [
            s.reaction ? TASTE_WORDS.reactions[s.reaction] : TASTE_WORDS.about,
            TASTE_WORDS.target(s.label ?? s.target),
          ].join(' '),
        }),
      })),
    ...(compatibility && {
      compatibility: compatibility.others.map(
        ({ name, shared, agreement }) => ({ name, shared, agreement }),
      ),
    }),
  }
}

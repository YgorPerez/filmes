import {
  personView,
  tvTitles,
  type Engine,
  type Outcome,
  type PersonView,
} from '@filmes/engine'
import type { TasteItem } from '@filmes/finder/client'
import { reply, missing } from './app-reply'
import {
  peopleFromEngine,
  type People,
  type Acting,
  type TagGroupChoice,
} from './people'
import { runFilmAction } from './film-action'

const invalid = () => reply({ error: 'invalid_request' }, 400)

function itemsOf(view: PersonView) {
  const items = new Map<string, TasteItem>()
  function item(film: string, title: string) {
    const entry = items.get(film) ?? { target: film, title, favorite: false }
    items.set(film, entry)
    return entry
  }
  for (const f of view.favorites) item(f.film, f.title).favorite = true
  for (const v of view.vetoes)
    if (isFilm(v.target)) item(v.target, v.label).veto = v.text
  const editable = new Set(view.seen.map((s) => s.factId))
  for (const r of view.ratings ?? []) {
    if (r.kind !== 'rating') continue
    const entry = item(r.filmId, r.title ?? r.filmId)
    entry.rating = r.rating * 2
    entry.derived = r.factId.startsWith('notas_de_episodios:')
    entry.editable = editable.has(r.factId)
  }
  return items
}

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
  return changeRating(change, action)
}

function isFilm(target: string) {
  return /^tt\d+$/.test(target)
}

function vetoItems(view: PersonView, groups: TagGroupChoice[]) {
  const others = new Map<string, TasteItem>()
  for (const { key, label } of groups)
    others.set(key, {
      target: key,
      title: label,
      favorite: false,
      vetoOnly: true,
    })
  for (const v of view.vetoes)
    if (!isFilm(v.target))
      others.set(v.target, {
        target: v.target,
        title: v.label,
        favorite: false,
        vetoOnly: true,
        veto: v.text,
      })
  return others.values()
}

export async function appTaste(
  engine: Engine,
  token: string,
  body: Record<string, unknown>,
  refused: (outcome: Outcome<never>) => Response,
) {
  const { person, target, action } = body
  if (typeof person !== 'string') return invalid()
  if (target !== undefined && (typeof target !== 'string' || !target))
    return invalid()
  if ((target === undefined) !== (action === undefined)) return invalid()
  const film = typeof target === 'string' && isFilm(target) ? target : undefined
  const grant = await engine.run(tvTitles(token, person, film ? [film] : []))
  if (grant.exitCode !== 0) return refused(grant)
  let view = await engine.run(personView(person))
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
  const items = itemsOf(view.output)
  const allowed = await engine.run(tvTitles(token, person, [...items.keys()]))
  if (allowed.exitCode !== 0) return refused(allowed)
  return reply({
    person,
    items: [
      ...allowed.output.map((id) => items.get(id)),
      ...vetoItems(view.output, groups.output),
    ],
  })
}

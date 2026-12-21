import {
  personView,
  tvTitles,
  type Engine,
  type Outcome,
  type PersonView,
} from '@filmes/engine'
import type { TasteItem } from '@filmes/finder/client'
import { reply, missing } from './app-reply'
import { peopleFromEngine } from './people'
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
    if (/^tt\d+$/.test(v.target)) item(v.target, v.label).veto = v.text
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

async function changeTaste(
  engine: Engine,
  view: PersonView,
  film: string,
  action: unknown,
) {
  const person = view.person
  const owner = { person, name: view.name, email: '' }
  const people = peopleFromEngine(engine)
  const films = view.favorites.map((f) => f.film)
  const veto = view.vetoes.find((v) => v.target === film)
  const rating = view.ratings?.find(
    (r) => r.filmId === film && r.kind === 'rating',
  )
  const editable = rating && view.seen.some((s) => s.factId === rating.factId)
  switch (action) {
    case 'favorite':
    case 'unfavorite':
      if (films.includes(film) === (action === 'favorite')) return
      return people.act(
        person,
        {
          kind: 'favorites',
          films:
            action === 'favorite'
              ? [...films, film]
              : films.filter((id) => id !== film),
        },
        owner,
      )
    case 'veto':
      if (veto) return
      return runFilmAction(
        people,
        owner,
        { kind: 'veto', text: 'nunca mais' },
        film,
      )
    case 'unveto':
      if (!veto) return
      return runFilmAction(
        people,
        owner,
        { kind: 'unveto', id: veto.factId },
        film,
      )
    case 'clear':
      if (!editable) return
      return people.act(
        person,
        { kind: 'edit', what: 'seen', id: rating.factId, rating: null },
        owner,
      )
    default:
      if (
        typeof action !== 'number' ||
        !Number.isInteger(action) ||
        action < 1 ||
        action > 10
      )
        return null
      if (editable && rating.rating * 2 === action) return
      return runFilmAction(
        people,
        owner,
        {
          kind: 'rate',
          rating: action,
          replaces: editable ? rating.factId : undefined,
        },
        film,
      )
  }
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
  const film =
    typeof target === 'string' && /^tt\d+$/.test(target) ? target : undefined
  const grant = await engine.run(tvTitles(token, person, film ? [film] : []))
  if (grant.exitCode !== 0) return refused(grant)
  let view = await engine.run(personView(person))
  if (view.exitCode !== 0) return refused(view)
  const people = peopleFromEngine(engine)
  const groups = await people.tagGroups()
  if (groups.exitCode !== 0) return refused(groups)
  if (typeof target === 'string') {
    if (film && !grant.output.includes(film)) return missing()
    const group = groups.output.find((g) => g.key === target)
    const veto = view.output.vetoes.find((v) => v.target === target)
    if (!film && action !== 'unveto' && !(action === 'veto' && group))
      return invalid()
    const done =
      !film && group && action === 'veto' && !veto
        ? await people.act(
            person,
            { kind: 'veto', target, text: group.label, group: true },
            { person, name: view.output.name, email: '' },
          )
        : await changeTaste(engine, view.output, target, action)
    if (done === null) return invalid()
    if (done && done.exitCode !== 0) return reply({ error: 'refused' }, 409)
    view = await engine.run(personView(person))
    if (view.exitCode !== 0) return refused(view)
  }
  const items = itemsOf(view.output)
  const allowed = await engine.run(tvTitles(token, person, [...items.keys()]))
  if (allowed.exitCode !== 0) return refused(allowed)
  const others = new Map<string, TasteItem>()
  for (const { key, label } of groups.output)
    others.set(key, {
      target: key,
      title: label,
      favorite: false,
      vetoOnly: true,
    })
  for (const v of view.output.vetoes)
    if (!/^tt\d+$/.test(v.target))
      others.set(v.target, {
        target: v.target,
        title: v.label,
        favorite: false,
        vetoOnly: true,
        veto: v.text,
      })
  return reply({
    person,
    items: [...allowed.output.map((id) => items.get(id)), ...others.values()],
  })
}

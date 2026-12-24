import type { PersonView } from '@filmes/engine'
import type { TasteItem } from '@filmes/finder/client'
import type { TagGroupChoice } from './people'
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

export function isFilm(target: string) {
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

export function tasteView(view: PersonView, groups: TagGroupChoice[]) {
  const items = itemsOf(view)
  return {
    films: [...items.keys()],
    permitted(allowed: readonly string[] = [...items.keys()]) {
      return {
        person: view.person,
        items: [
          ...allowed.flatMap((id) => items.get(id) ?? []),
          ...vetoItems(view, groups),
        ],
      }
    },
  }
}

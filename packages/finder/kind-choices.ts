import {
  keepsKind,
  type KindSides,
  type TitleKindFields,
  type TitleKindName,
} from '@filmes/engine/title-word'
import { nextTriState, type TriState } from './filter-cycle.ts'
import { KIND_PARAM } from './filter-fields.ts'

// The kinds of title Explorar includes and excludes (#3172, spec #3166 D2),
// the same on the site, the phone and the TV. The page is the union of the
// included ones (every kind, with none) minus the excluded ones; Anime is
// some films and some séries, so "Séries without Anime" is a page.
// Client-safe.

export const GALLERY_KINDS = ['filme', 'serie', 'anime'] as const
export type GalleryKind = (typeof GALLERY_KINDS)[number]

/** Each kind's name, in the row and in Filtros. */
export const KIND_WORDS: Readonly<Record<GalleryKind, string>> = {
  filme: 'Filmes',
  serie: 'Séries',
  anime: 'Anime',
}

/** A list of its own (#3189) with no title of the kinds that are on. */
export const NONE_OF_KINDS = 'Nenhum título desses tipos aqui.'

/** The kinds that are on; one that is absent is neither. */
export type KindState = Readonly<
  Partial<Record<GalleryKind, 'include' | 'exclude'>>
>

/** An address's or the app's filters, of which only the kinds are read. */
type Source = Readonly<Record<string, unknown>>

/** The kinds as an address says them, each a comma list. */
export type KindFields = {
  readonly tipo?: string
  readonly 'sem-tipo'?: string
}

const listed = (value: unknown) =>
  [value]
    .flat()
    .flatMap((v) => (typeof v === 'string' ? v.split(',') : []))
    .map((v) => v.trim())

/** The kinds `source` says; one on both sides is excluded. */
export function kindStateOf(source: Source): KindState {
  const include = listed(source[KIND_PARAM.include])
  const exclude = listed(source[KIND_PARAM.exclude])
  const state: Partial<Record<GalleryKind, 'include' | 'exclude'>> = {}
  for (const kind of GALLERY_KINDS)
    if (exclude.includes(kind)) state[kind] = 'exclude'
    else if (include.includes(kind)) state[kind] = 'include'
  return state
}

/** The kinds on one side, in their own order. */
export const kindsOn = (state: KindState, side: 'include' | 'exclude') =>
  GALLERY_KINDS.filter((kind) => state[kind] === side)

export function kindFieldsOf(state: KindState): KindFields {
  const include = kindsOn(state, 'include').join(',')
  const exclude = kindsOn(state, 'exclude').join(',')
  return {
    ...(include && { tipo: include }),
    ...(exclude && { 'sem-tipo': exclude }),
  }
}

/** Each kind as the engine names it. */
const ENGINE_KINDS = {
  filme: 'film',
  serie: 'show',
  anime: 'anime',
} as const satisfies Record<GalleryKind, TitleKindName>

/** The kinds of `source` as the engine's reads take them. */
export function kindSides(source: Source): KindSides {
  const state = kindStateOf(source)
  const side = (of: 'include' | 'exclude') =>
    kindsOn(state, of).map((kind) => ENGINE_KINDS[kind])
  return { include: side('include'), exclude: side('exclude') }
}

/** The titles that the kinds of `source` keep. */
export const ofKinds = <T extends TitleKindFields>(
  titles: readonly T[],
  source: Source,
): readonly T[] => {
  const sides = kindSides(source)
  return titles.filter((title) => keepsKind(title, sides))
}

/** A kind over a list: its state, and the kinds one step along its cycle
 * leads to. */
export type KindChoice = {
  readonly key: GalleryKind
  readonly label: string
  readonly on: boolean
  readonly state: TriState
  readonly next: KindFields
}

/** The kinds as three taps (#3172), the others as they are. Over a list of
 * its own (#3189), only the ones `held` there, and any that is on. */
export function kindRow(
  state: KindState,
  held?: readonly TitleKindName[],
): KindChoice[] {
  return GALLERY_KINDS.filter(
    (kind) => state[kind] || !held || held.includes(ENGINE_KINDS[kind]),
  ).map((kind) => {
    const { [kind]: now = 'none', ...others } = state
    const next = nextTriState(now)
    return {
      key: kind,
      label: KIND_WORDS[kind],
      on: now === 'include',
      state: now,
      next: kindFieldsOf(
        next === 'none' ? others : { ...others, [kind]: next },
      ),
    }
  })
}

/** Whether any kind of `source` is on. */
export const anyKind = (source: Source) => kindSlot(source) !== 'todos'

/** Only the kinds of `source`. */
export const kindFields = (source: Source) => kindFieldsOf(kindStateOf(source))

/** The one kind of title the page can hold, a film or a Série de TV; none
 * when it can hold both, as under Anime. */
export function singleKind(source: Source): 'filme' | 'serie' | undefined {
  const state = kindStateOf(source)
  const every = kindsOn(state, 'include').length === 0
  const holds = (kind: 'filme' | 'serie') =>
    state[kind] !== 'exclude' &&
    (every || state[kind] === 'include' || state.anime === 'include')
  const films = holds('filme')
  return films === holds('serie') ? undefined : films ? 'filme' : 'serie'
}

/** The kind of a group's Recomendação, which is of one alone: the page's,
 * the séries when they or the Anime are asked by name and the films are not
 * (#3189: most anime are séries), else the films. */
export function groupKind(source: Source): 'filme' | 'serie' {
  const { filme, serie, anime } = kindStateOf(source)
  const shows = serie === 'include' || anime === 'include'
  return (
    singleKind(source) ?? (shows && filme !== 'include' ? 'serie' : 'filme')
  )
}

/** Whether the only titles a group asks for by name are the Anime, which
 * the Recomendação takes as a Restrição (#3190). */
export function groupAnime(source: Source): boolean {
  const on = kindsOn(kindStateOf(source), 'include')
  return on.length === 1 && on[0] === 'anime'
}

/** Where a device keeps the filters of a combination of kinds: `todos`,
 * `serie`, `serie+sem-anime`. One kind alone keeps the name it had. */
export type KindSlot =
  | 'todos'
  | GalleryKind
  | `sem-${GalleryKind}`
  | `${string}+${string}`

export function kindSlot(source: Source): KindSlot {
  const state = kindStateOf(source)
  const names = [
    ...kindsOn(state, 'include'),
    ...kindsOn(state, 'exclude').map((kind) => `sem-${kind}` as const),
  ]
  return (names.join('+') || 'todos') as KindSlot
}

/** The kinds a slot is of: none for a name this version does not know. */
export function slotKinds(slot: unknown): KindFields {
  const names = typeof slot === 'string' ? slot.split('+') : []
  return kindFields({
    tipo: names,
    'sem-tipo': names.flatMap((name) =>
      name.startsWith('sem-') ? [name.slice(4)] : [],
    ),
  })
}

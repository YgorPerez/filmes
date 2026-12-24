import {
  ANIME_KINDS,
  ASK_FILM,
  ASK_KINDS,
  ASK_LINES,
  ASK_ROWS,
  kindFields,
  kindOfFields,
  type AskLine,
  type AskRow,
  type AskedKind,
} from './ask-words.ts'
import type { Option } from './discovery'
import {
  LIST_GROUPS,
  ORIGIN_GROUPS,
  GALLERY_PARAMS,
  GALLERY_AGE_RATINGS,
} from './filter-fields.ts'
import { offered, LIST_FILTERS } from './filter-options.ts'
import { SESSION_PARAMS } from './filter-query.ts'

export type RequestGuide = {
  lists: Parameters<typeof offered>[0]
  moods: string[]
  sliders: {
    name: string
    label: string
    defaultStep: number
    steps: { label: string }[]
  }[]
}
export type RequestGroup = {
  key: string
  title: string
  options: Option[]
  multiple?: boolean
  exclude?: string
  lookup?: string
  input?: boolean
}
export type Picks = Record<string, (Option & { summary?: string })[]>
const choices = (values: readonly (string | number)[]) =>
  values.map((v) => ({ value: String(v), label: String(v) }))
const group = (
  key: string,
  title: string,
  options: Option[],
  extra: Partial<RequestGroup> = {},
): RequestGroup => ({ key, title, options, ...extra })
/** The list filters whose name on Explorar repeats another here. */
const TITLES: Partial<Record<(typeof LIST_GROUPS)[number], string>> = {
  moods: 'Só de ou nada de um Clima',
  services: 'Serviço de streaming',
  tags: 'Só de ou nada de uma tag',
}
const toggle = (key: string, title: string) =>
  group(key, title, [{ value: 'sim', label: 'Sim' }])
const number = (key: string, title: string, values: number[] = []) =>
  group(key, title, choices(values), { input: true })

export function requestGroups(
  { lists, moods, sliders }: RequestGuide,
  people: Option[],
): RequestGroup[] {
  const menu = offered(lists)
  return [
    group('tipo', 'Tipo', [...ASK_KINDS]),
    group('anime', ASK_FILM.animeKind, [...ANIME_KINDS]),
    group('climas', 'Clima', choices(moods), { multiple: true }),
    group('parecido', ASK_FILM.lines.parecido, [], {
      multiple: true,
      lookup: 'parecido',
    }),
    number('duracao', 'Duração máxima em minutos', [90, 120, 150, 180]),
    number('duracao-min', 'Duração mínima em minutos'),
    number('crianca', 'Idade da criança', [0, 6, 10, 12, 14, 16]),
    toggle('sem-lento', 'Nada lento'),
    toggle('sem-tristeza', 'Nada triste'),
    toggle('sem-violencia', 'Nada violento'),
    group('gatilhos', 'Gatilhos separados por vírgula', [], { input: true }),
    group('sem-ja-visto-campo', 'Já visto', [
      { value: 'sim', label: 'Aceitar títulos já vistos' },
    ]),
    toggle('so-das-listas', 'Só das Listas'),
    group('serie', 'Série na ordem', [
      { value: 'anterior', label: 'Anterior' },
      { value: 'todos', label: 'Todos os anteriores' },
      { value: 'tanto-faz', label: 'Tanto faz' },
    ]),
    group('regra', 'Regra de escolha', [
      { value: 'padrao', label: 'Padrão' },
      { value: 'media', label: 'Média' },
      ...people.map((p) => ({
        value: 'de:' + p.value,
        label: 'De ' + p.label,
      })),
    ]),
    number('quantos', 'Quantos títulos', [3, 5, 10]),
    number('desde', 'Desde o ano'),
    number('ate', 'Até o ano'),
    group('idioma', 'Idioma', [], { input: true }),
    group('nota-minima', 'Nota mínima no IMDb', choices([7.5, 8, 8.5, 9, 9.5])),
    number('votos-minimos', 'Votos no IMDb', [1000, 10000, 100000]),
    group('classificacao', 'Classificação até', choices(GALLERY_AGE_RATINGS)),
    toggle('maior-nota', 'Maior nota'),
    group('servico', 'Só o que temos', menu.services, { multiple: true }),
    group(
      'oferta',
      'Tipo de oferta',
      Object.entries({
        assinatura: 'Assinatura',
        gratis: 'Grátis',
        aluguel: 'Aluguel',
        compra: 'Compra',
      }).map(([value, label]) => ({ value, label })),
      { multiple: true },
    ),
    group('tags', 'Preferir tags', menu.tags, {
      multiple: true,
      lookup: 'tag',
    }),
    ...LIST_GROUPS.map((name) =>
      group(
        SESSION_PARAMS[name].include,
        TITLES[name] ?? LIST_FILTERS.groups[name],
        menu[name],
        {
          multiple: true,
          exclude: SESSION_PARAMS[name].exclude,
          ...(['people', 'sagas', 'studios', 'composers', 'tags'].includes(
            name,
          ) && { lookup: GALLERY_PARAMS[name].include }),
        },
      ),
    ),
    ...sliders
      .filter((s) => s.name !== 'era')
      .map((slider) =>
        group(
          'painel-' + slider.name,
          slider.label,
          slider.steps.map(({ label }, i) => ({
            value: String(i + 1),
            label: label + (slider.defaultStep === i + 1 ? ' (padrão)' : ''),
          })),
        ),
      ),
  ]
}

/** The current request of a Sessão, as Editar o pedido reads it (#2980):
 * the form's fields, and the names of the values the guide does not list. */
export type AskedRequest = {
  version: number
  fields: Record<string, string[]>
  labels: Record<string, string>
  words?: string
}

/** The picks the screen starts with, for the request `asked`. */
export function picksOf(guide: RequestGuide, asked: AskedRequest): Picks {
  const { fields, labels } = asked
  const pick = (options: Option[]) => (value: string) =>
    options.find((o) => o.value === value) ?? {
      value,
      label: labels[value] ?? value,
    }
  const picks: Picks = {}
  for (const { key, exclude, options } of requestGroups(guide, []))
    for (const name of exclude ? [key, exclude] : [key]) {
      const values = fields[name]
      if (values?.length) picks[name] = values.map(pick(options))
    }
  return picks
}

/** What a Nova Sessão parecida starts with, from the page of `title`. */
export const similarPicks = (title: {
  id: string
  title: string
  kind?: 'film' | 'show' | null
  anime?: boolean | null
}): Picks => {
  const { id, title: label, kind, anime } = title
  return {
    parecido: [{ value: id, label }],
    ...((kind === 'show' || anime) &&
      kindPicks({ kind: kind ?? 'film', anime: !!anime })),
  }
}

/** The kind `asked` as picks. */
const kindPicks = (asked: AskedKind): Picks =>
  Object.fromEntries(
    Object.entries(kindFields(asked)).map(([key, value]) => [
      key,
      ASK_KINDS.filter((kind) => kind.value === value),
    ]),
  )

/** The kind the picks ask. */
export const askedKind = (picks: Picks): AskedKind =>
  kindOfFields(picks.tipo?.[0]?.value, picks.anime?.[0]?.value)

export function guideFields(picks: Picks) {
  const fields: Record<string, string[]> = {}
  for (const [key, items] of Object.entries(picks)) {
    if (!items.length) continue
    const values = items.map((item) => item.value)
    fields[key] = key === 'parecido' ? [values.join(',')] : values
  }
  if (fields.servico) fields['so-o-que-temos'] = ['sim']
  if (fields.regra?.[0]?.startsWith('de:')) {
    fields.de = [fields.regra[0].slice(3)]
    fields.regra = ['de']
  }
  return fields
}

/** The line or the row each field is in (#2956, #3191), as the site's; the
 * Painel's rulers, the ones `painel-` opens, are in the Ajuste fino. */
const PLACES = {
  parecido: ['parecido', SESSION_PARAMS.people.include],
  onde: ['servico', 'oferta', SESSION_PARAMS.services.include],
  limites: [
    'sem-ja-visto-campo',
    'sem-lento',
    'sem-tristeza',
    'sem-violencia',
    'crianca',
    'duracao-min',
    'nota-minima',
    'votos-minimos',
    'gatilhos',
    'so-das-listas',
    SESSION_PARAMS.moods.include,
  ],
  genero: [SESSION_PARAMS.genres.include],
  origem: [
    SESSION_PARAMS.decades.include,
    'desde',
    'ate',
    ...ORIGIN_GROUPS.map((name) => SESSION_PARAMS[name].include),
    'idioma',
    'maior-nota',
    'classificacao',
  ],
  tags: ['tags', SESSION_PARAMS.tags.include],
  ajuste: ['quantos', 'regra', 'serie'],
} as const satisfies Partial<Record<AskLine | AskRow, readonly string[]>>

type AskGroup = keyof typeof PLACES

const isGroup = (key: AskLine | AskRow): key is AskGroup => key in PLACES

export type AskFields = {
  key: AskGroup
  title: string
  fields: RequestGroup[]
}

/** Mais ajustes (#2956): the fields O que assistir? does not ask on its
 * screen, in the order of the site: until #3192 brings the lines and the rows
 * to the app, one sheet has them. An open Sessão keeps its Regra, so Editar o
 * pedido (`editing`) leaves it out. */
export function askGroups(
  guide: RequestGuide,
  people: Option[],
  editing = false,
): AskFields[] {
  const all = new Map(requestGroups(guide, people).map((g) => [g.key, g]))
  const moods = all.get(SESSION_PARAMS.moods.include)
  // The screen's Clima already refuses one on its second tap.
  if (moods)
    all.set(moods.key, {
      ...moods,
      title: 'Só de um Clima',
      exclude: undefined,
    })
  if (editing) all.delete('regra')
  const held = (keys: readonly string[]) =>
    keys.flatMap((key) => all.get(key) ?? [])
  const rulers = [...all.keys()].filter((key) => key.startsWith('painel-'))
  const titles = { ...ASK_FILM.lines, ...ASK_FILM.rows }
  return [...ASK_LINES, ...ASK_ROWS].filter(isGroup).map((key) => ({
    key,
    title: titles[key],
    fields: held(key === 'ajuste' ? [...rulers, ...PLACES[key]] : PLACES[key]),
  }))
}

/** What a field holds: "Comédia · sem Terror"; null with nothing set. */
export function groupLine({ key, exclude }: RequestGroup, picks: Picks) {
  const values = [
    ...(picks[key] ?? []).map((item) => item.label),
    ...((exclude && picks[exclude]) || []).map((item) => 'sem ' + item.label),
  ]
  return values.length ? values.join(' · ') : null
}

/** How many are set in Mais ajustes. */
export const moreCount = (groups: readonly AskFields[], picks: Picks) =>
  groups
    .flatMap((group) => group.fields)
    .reduce(
      (n, { key, exclude }) =>
        n +
        (picks[key]?.length ?? 0) +
        ((exclude && picks[exclude]?.length) || 0),
      0,
    )

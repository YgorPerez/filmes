import { LIST_FILTERS } from './list-filter-groups'
import type { KeyboardEvent } from 'react'
import type { StepFlow } from './request-fields'
import {
  DEFAULT_SESSION_OFFERS,
  PRESENT_CHILD,
  SESSION_OFFERS,
  UNSEEN_SHOWN,
  type SessionOffer,
  STEPS,
  type Step,
  type StepScreenId,
} from '#/content/session-request'
import {
  SESSION_PARAMS,
  fieldsOf,
  listStateOf,
  ORIGIN_GROUPS,
} from '#/content/list-filter-params'
import { activeFilters } from './ds/filter-state'
import { SESSIONS } from './session-actions'
import { durationOf } from './preset-summary'

export const REQUEST_STEPS = {
  /** "Passo 3 de 12", over each question. */
  place: (n: number, of: number) => `Passo ${n} de ${of}`,
  summaryPlace: 'Resumo',
  back: 'Voltar',
  next: 'Continuar',
  /** The last step's way on: to the summary. */
  toSummary: 'Ver o resumo',
  /** Every step's way out: the defaults for the steps left. */
  now: 'Recomendar já',
  /** The summary's word for a step left as it was. */
  any: 'Tanto faz',
  /** The line on the step she stays on once a chip filled the steps
   * (#1504). */
  filled: {
    household: (name: string) =>
      `${name} preencheu os passos. Siga para conferir ou mudar.`,
    preset: (name: string) =>
      `O Programa ${name} preencheu os passos. Siga para conferir ou mudar.`,
  },
  steps: {
    quem: {
      title: 'Quem vai assistir?',
      lead: 'Você já está na lista. Toque em quem mais vem.',
      line: 'Quem',
    },
    tipo: {
      title: 'Filme ou série?',
      lead: 'A lista toda é de um tipo.',
      line: 'Tipo',
    },
    clima: {
      title: 'Qual o clima de hoje?',
      line: 'Clima',
    },
    /** Its lead is Só o que temos's, under that choice (#1645). */
    onde: {
      title: 'Onde vocês vão assistir?',
      line: 'Onde',
    },
    genero: {
      title: 'Gênero e época',
      lead: 'Só os filmes destes gêneros e destas décadas.',
      line: 'Gênero',
    },
    origem: {
      title: 'Origem e prêmios',
      lead: 'País, idioma, prêmios, listas, saga, compositor, estúdio e classificação.',
      line: 'Origem',
    },
    tags: {
      title: 'Algum subgênero ou tag?',
      lead: 'Uma tag puxa a lista; no "só", fica só ela.',
      line: 'Tags',
    },
    painel: {
      title: 'O Painel',
      lead: 'Cada régua empurra a ordem para um lado; não tira filme.',
      line: 'Painel',
    },
    grupo: {
      title: 'Como o grupo escolhe',
      lead: 'Quantos filmes, a Regra e a ordem das séries.',
      line: 'Grupo',
    },
    tempo: {
      title: 'Quanto tempo vocês têm?',
      lead: 'O filme mais longo que cabe na noite.',
      line: 'Tempo',
    },
    limites: {
      title: 'Algum limite?',
      lead: 'O que não pode entrar hoje, e por quê.',
      line: 'Limites',
    },
    parecido: {
      title: 'Parecido com um filme ou com alguém?',
      lead: 'Escolha um filme de que gostaram, ou um diretor ou ator.',
      line: 'Parecido',
    },
  },
  /** The Clima step's one list and its switch (#1580). */
  clima: {
    /** The step's lead, by what the Climas do now (#1645): a puxa only
     * orders; Só esses climas and nada de take films out. */
    lead: (sides: Readonly<Record<string, 'include' | 'exclude'>> = {}) => {
      const said = Object.values(sides)
      const only = said.includes('include')
      const none = said.includes('exclude')
      if (only)
        return none
          ? 'Fica só o filme desses climas, e sai o do "nada de".'
          : 'Fica só o filme desses climas; os outros saem.'
      return none
        ? 'Puxa a lista para esse lado; o "nada de" tira o filme.'
        : 'Puxa a lista para esse lado; não tira filme.'
    },
    chips: 'Climas',
    hint: 'Um toque puxa, outro é nada de, três voltam ao normal.',
    stateOf: (mood: string, state: 'include' | 'exclude') =>
      state === 'include' ? mood : `nada de ${mood}`,
    only: 'Só esses climas',
    onlyHint: (moods: readonly string[]) =>
      `Fica só o filme de ${moods.length <= 1 ? (moods[0] ?? '') : `${moods.slice(0, -1).join(', ')} ou ${moods.at(-1)}`}.`,
    /** The summary's line with the switch on: "só leve e pra rir". */
    onlyLine: (moods: readonly string[]) =>
      `só ${moods.length <= 1 ? (moods[0] ?? '') : `${moods.slice(0, -1).join(', ')} e ${moods.at(-1)}`}`,
  },
  /** The first step's ways to fill the rest at once. */
  shortcuts: {
    title: 'Ou vá direto',
    lead: 'Uma frase, um Programa ou uma Casa preenchem os passos.',
  },
  summary: {
    title: 'Resumo da noite',
    lead: 'Toque numa linha para mudar.',
    /** The fold of the steps left as they were (#1593). */
    more: (n: number) =>
      n === 1 ? 'Mais 1 sem escolha' : `Mais ${n} sem escolha`,
    /** Each line's button, for the screen reader. */
    change: (step: string, value: string) => `${step}: ${value}. Mudar`,
  },
  /** "Você, Iara e Teo". */
  people: (names: readonly string[]) =>
    names.length <= 1
      ? (names[0] ?? '')
      : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`,
  you: 'Você',
  /** Só o que temos, by the services. */
  where: (services: readonly string[]) =>
    services.length === 0
      ? 'só no que vocês têm'
      : `só em ${services.join(', ')}`,
  withPeople: (n: number) =>
    n === 1 ? 'com 1 pessoa escolhida' : `com ${n} pessoas escolhidas`,
  decades: 'Década',
  exactYear: 'Ano exato',
  /** "anos 90", "anos 2000": the Galeria's word too (#1556). */
  decade: LIST_FILTERS.decadeOf,
  rating: 'Nota no IMDb',
  /** The Galeria's filters of the steps (#1531). */
  gallery: {
    offers: 'O que conta no serviço',
    offersHint:
      'Vale para os serviços escolhidos acima. Sem escolher, contam assinatura e grátis.',
    offerNames: {
      assinatura: 'Assinatura',
      gratis: 'Grátis ou com anúncios',
      aluguel: 'Aluguel',
      compra: 'Compra',
    },
    offersLine: (offers: readonly string[]) => {
      const words: Readonly<Record<string, string>> = {
        assinatura: 'assinatura',
        gratis: 'grátis',
        aluguel: 'aluguel',
        compra: 'compra',
      }
      const said = offers.map((offer) => words[offer] ?? offer)
      return `conta ${said.length <= 1 ? (said[0] ?? '') : `${said.slice(0, -1).join(', ')} e ${said.at(-1)}`}`
    },
    topRated: 'Só os 250 de maior nota no IMDb',
    topRatedLine: 'os 250 de maior nota',
    ageRating: 'Classificação indicativa',
    ageRatingHint: 'Filme sem classificação fica de fora.',
    ageRatingAny: 'Tanto faz',
    ageRatingOf: (badge: string) =>
      badge === 'L' ? 'Livre' : `Até ${badge} anos`,
    ageRatingLine: (badge: string) =>
      badge === 'L' ? 'só livres' : `classificação até ${badge}`,
  },
} as const

/** Enter on a step goes on, never opens the Session: in the sentence it
 * reads it, and the searches keep their own Enter (#1480). */
export function stepEnter(flow: StepFlow) {
  return (event: KeyboardEvent<HTMLFormElement>) => {
    if (event.key !== 'Enter' || flow.screen === 'resumo') return
    const target = event.target as HTMLElement
    if (!(target instanceof HTMLInputElement)) return
    if (target.name === 'buscar' || target.name === 'pessoa-nova') return
    if (target.getAttribute('role') === 'combobox') return
    event.preventDefault()
    if (target.name === 'pedido')
      target.form
        ?.querySelector<HTMLButtonElement>('button[name="ler"]')
        ?.click()
    else flow.next()
  }
}

// The Década of Pedir filme's Gênero e época step (#1506, #1531, map
// #1503) is the list filters' decades (`filters.include.decades` and
// `exclude`, #988), the Galeria's three-state chips (#1556). Here, how the
// summary says the ones included.

const short = (decade: number) =>
  decade < 2000 ? String(decade).slice(2) : String(decade)

/** The decades as the summary says them: "anos 80", "anos 80 e 90",
 * "anos 70, 80 e 2000"; null with none. */
export function decadesLine(decades: readonly number[]): string | null {
  const sorted = [...decades].sort((a, b) => a - b)
  if (sorted.length === 0) return null
  if (sorted.length === 1) return REQUEST_STEPS.decade(sorted[0] as number)
  const words = sorted.map(short)
  return `anos ${words.slice(0, -1).join(', ')} e ${words.at(-1)}`
}

const number = (n: number) => n.toLocaleString('pt-BR')

export const ADJUST = {
  /** A value the filters take out. */
  excluded: (label: string) => `sem ${label}`,
  /** What the Grupo step holds that the bar's night does not say: how
   * many films, the Regra and the Série na ordem, off their defaults. */
  listOf: (n: number) => `lista de ${number(n)}`,
  rules: { media: 'pela média', de: 'pelo gosto de uma Pessoa' },
  seriesOrders: {
    todos: 'série: só com todos os anteriores vistos',
    'tanto-faz': 'série em qualquer ordem',
  },
  /** The people's group. */
  people: 'Com um diretor ou ator?',
  /** The services' group, under Só o que temos (#1645): not the step's
   * question again. */
  services: 'Só nestes serviços',
  /** Over groups whose chips only mark and unmark. */
  includeHint: 'Um toque marca, outro desmarca.',
} as const

// The Grade de sementes's words (#499, map #455).

/** "A", "A e B", "A, B e C". */
const joined = (items: readonly string[]) =>
  items.length <= 1
    ? (items[0] ?? '')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1) ?? ''}`

export const SEED_GRID = {
  title: 'Filmes como o de hoje',
  /** The title on a night of Séries de TV (#531). */
  showTitle: 'Séries como a de hoje',
  lead: 'Toque nos que têm a cara da noite: a lista vem parecida com eles.',
  /** The row of the picks above the grid. */
  chosen: (count: number) => `Sua escolha · ${count}`,
  /** The remove badge, for the screen reader. */
  remove: (label: string) => `Desmarcar ${label}`,
  /** Under a tile no Presente has seen: "novo pra você" when she is
   * alone (#966). */
  newTo: (solo: boolean) => (solo ? 'Novo pra você' : 'Novo pra vocês'),
  full: (max: number) =>
    `Você escolheu ${max}, o máximo. Desmarque um para trocar.`,
  noAttendees: 'Marque quem vai assistir para ver os filmes.',
  showNoAttendees: 'Marque quem vai assistir para ver as séries.',
  /** The filter row over the grid (#1582), for the screen reader. */
  filters: 'Filtrar os filmes',
  /** Já vi's toggle: seen by anyone in Quem. */
  seenLabel: 'Alguém de quem vai assistir já viu?',
  /** Já vi's "either" state, short: the row keeps one line (#1646). */
  seenAny: 'Todos',
  /** The line over the tiles, by Já vi's state (#1646). */
  seenHint: {
    any: 'Vistos ou não por quem vai assistir.',
    seen: 'Filmes que alguém de quem vai assistir já viu.',
    unseen: 'Filmes que ninguém de quem vai assistir viu.',
  },
  /** A closed Gênero or Década chip: the value on, and how many more
   * (#1646). */
  chip: (first: string, more: number) =>
    more === 0 ? first : `${first} +${more}`,
  /** No tile with the filters on; `seen` while Já vi is on. */
  empty: (seen: boolean) =>
    seen
      ? 'Ninguém de quem vai assistir viu um filme com esses filtros.'
      : 'Nenhum filme com esses filtros.',
  loading: 'Carregando…',
  showLoading: 'Carregando…',
  /** The panel's summary line. */
  summary: (labels: readonly string[]) => `parecidos com ${joined(labels)}`,
} as const

// The Restrições a request form asks for so far, read from its fields:
// the night on the bar by Recomendar (#272) and the summary's lines
// (#1531).

/** A text field's value; a file (none here) is no text. */
const fieldText = (data: FormData, name: string): string => {
  const value = data.get(name)
  return typeof value === 'string' ? value : ''
}

/** The words of a list field ("assustador, tenso"). */
const listed = (data: FormData, name: string) =>
  fieldText(data, name)
    .split(',')
    .map((word) => word.trim())
    .filter((word) => word !== '')

/** A filter's value by its name in the sheet, or null when the page does
 * not have it (a person a search found). */
export type FilterLabel = (group: string, value: string) => string | null

/** The list filters but the Climas: each one named, as the steps say it
 * ("Drama", "sem Terror"), when `label` knows it (#1239), and the rest
 * counted. */
function filtersOf(
  lists: ReturnType<typeof listStateOf>,
  label: FilterLabel | undefined,
): string[] {
  const on = activeFilters(lists).filter((f) => f.group !== 'moods')
  const named: string[] = []
  let unnamed = 0
  for (const filter of on) {
    const name = label?.(filter.group, filter.value) ?? null
    if (name === null) unnamed += 1
    else named.push(filter.state === 'exclude' ? ADJUST.excluded(name) : name)
  }
  return unnamed > 0 ? [...named, SESSIONS.form.night.filters(unnamed)] : named
}

/** The Galeria's filters of Pedir filme's steps (#1531), each as the
 * night says it, or null: the offers that count with a service, "Os 250
 * de maior nota" and the "Classificação indicativa". */
function galleryParts(data: FormData) {
  const { gallery } = REQUEST_STEPS
  const offers = data
    .getAll('oferta')
    .map(String)
    .filter((offer): offer is SessionOffer => offer in SESSION_OFFERS)
  const service =
    Object.keys(listStateOf(fieldsOf(data), SESSION_PARAMS).services ?? {})
      .length > 0
  const plain =
    !service ||
    offers.length === 0 ||
    offers.join() === DEFAULT_SESSION_OFFERS.join()
  const rating = fieldText(data, 'classificacao')
  return {
    offers: plain ? null : gallery.offersLine(offers),
    topRated: data.get('maior-nota') === 'sim' ? gallery.topRatedLine : null,
    ageRating: rating === '' ? null : gallery.ageRatingLine(rating),
  }
}

function detailLimits(data: FormData): (string | null)[] {
  const { night } = SESSIONS.form
  const filled = (name: string) => fieldText(data, name).trim() !== ''
  const child = fieldText(data, 'crianca') || fieldText(data, PRESENT_CHILD)
  const year = (name: string) =>
    filled(name) ? Number(fieldText(data, name)) : null
  const [since, until] = [year('desde'), year('ate')]
  const triggers = listed(data, 'gatilhos')
  const votes = fieldText(data, 'votos-minimos')
  return [
    child === '' ? null : night.child(child),
    since === null && until === null ? null : night.years(since, until),
    filled('idioma') ? night.language(fieldText(data, 'idioma').trim()) : null,
    triggers.length > 0 ? night.triggers(triggers) : null,
    votes === '' ? null : night.minVotes(Number(votes)),
    ...Object.values(galleryParts(data)),
  ]
}

function viewingLimits(data: FormData) {
  const { night } = SESSIONS.form
  return [
    data.has('sem-lento') ? night.noSlow : null,
    data.has('sem-violencia') ? night.noViolence : null,
    data.has('sem-tristeza') ? night.noSad : null,
    data.has(UNSEEN_SHOWN) && data.get('sem-ja-visto') !== 'sim'
      ? night.seenToo
      : null,
    data.has('so-das-listas') ? night.watchlistOnly : null,
    data.get('so-o-que-temos') === 'sim' ? night.onlyOurs : null,
  ]
}

/** The Restrições the form asks for so far, as the Cartaz's label says
 * them (#272), each one named (#1103); the filters named by `label`, or
 * counted. Without `withLists`, the list filters stay out: the steps
 * name each one themselves (#1531). */
function limitsOf(
  data: FormData,
  {
    withLists = true,
    label,
  }: { withLists?: boolean; label?: FilterLabel } = {},
): string[] {
  const { night } = SESSIONS.form
  const noMoods = data.getAll('sem-climas').map(String)
  const onlyMoods = data.getAll('so-climas').map(String)
  const rating = fieldText(data, 'nota-minima')
  const lists = listStateOf(fieldsOf(data), SESSION_PARAMS)
  return [
    rating === '' ? null : night.minRating(Number(rating)),
    withLists && onlyMoods.length > 0 ? night.onlyMoods(onlyMoods) : null,
    withLists && noMoods.length > 0 ? night.noMoods(noMoods) : null,
    ...viewingLimits(data),
    ...detailLimits(data),
    ...(withLists ? filtersOf(lists, label) : []),
  ].filter((item): item is string => item !== null)
}

// What the request's form says in words: the pieces of the night line by
// Recomendar and of the summary, read from the form's data.

/** The count, the Regra and the Série na ordem off their defaults. */
function choicesOf(data: FormData): string[] {
  const text = (name: string) => {
    const value = data.get(name)
    return typeof value === 'string' ? value.trim() : ''
  }
  const count = Number(text('quantos'))
  const rule = text('regra') as keyof typeof ADJUST.rules
  const series = text('serie') as keyof typeof ADJUST.seriesOrders
  return [
    count > 0 ? ADJUST.listOf(count) : null,
    ADJUST.rules[rule] ?? null,
    ADJUST.seriesOrders[series] ?? null,
  ].filter((item): item is string => item !== null)
}

/** Where a section of the steps lands: its id. */
export const ADJUST_IDS = {
  similar: 'ajustar-parecido',
  constraints: 'ajustar-restricoes',
} as const

/** The Presentes the form holds: the chips marked, and never the select
 * of "Chamar mais alguém" left on "Escolha" (#1156). */
export const presentOf = (data: FormData) =>
  data
    .getAll('presentes')
    .map(String)
    .filter((slug) => slug !== '')

/** What the night line says besides the form's own fields: the Painel's
 * steps and tags and the films of "Parecido com", which live in the page's
 * state (#1166). */
export type NightExtras = {
  steps: readonly string[]
  tags: readonly string[]
  similar: readonly string[]
  /** The list filters' names (#1239); without it, they are counted. */
  label?: FilterLabel
}

/** What the form asks besides who: the kind, the Climas (on the page
 * since #933), the duration, the Painel and the tags off their default and the
 * Restrições, as the shelf label would say them. */
export function requestOf(data: FormData, extras: NightExtras): string[] {
  return [
    data.get('tipo') === 'serie' ? SESSIONS.form.night.show : null,
    ...data.getAll('climas').map(String),
    durationOf(Number(data.get('duracao')), Number(data.get('duracao-min'))),
    ...extras.steps,
    ...extras.tags,
    extras.similar.length > 0 ? SEED_GRID.summary(extras.similar) : null,
    ...limitsOf(data, extras.label ? { label: extras.label } : {}),
    ...choicesOf(data),
  ].filter((item): item is string => item !== null)
}

// Pedir filme step by step (#1480, map #1209): the request's form as twelve
// questions, one per screen, then the summary, a line per step (#1531,
// map #1503: every Galeria filter but the order has a step, and there
// is no Ajustar). The steps
// are only where a field shows: every field is still the one form's, under
// the name it always posted, so the summary of Editar o pedido (#1481)
// reads the same lines from its own form.

export {
  STEPS,
  isStepScreen,
  type Step,
  type StepScreenId,
} from '#/content/session-request'

/** The screen after `screen`, and the one before; null at either end. */
export const nextOf = (screen: StepScreenId): StepScreenId | null =>
  screen === 'resumo' ? null : (STEPS[STEPS.indexOf(screen) + 1] ?? 'resumo')

export const previousOf = (screen: StepScreenId): StepScreenId | null =>
  screen === 'resumo'
    ? STEPS[STEPS.length - 1]
    : (STEPS[STEPS.indexOf(screen) - 1] ?? null)

/** What the summary needs besides the form: the names of the Pessoas,
 * the services, the films of the Parecido and the people's labels. */
type StepContext = {
  people: readonly { person: string; name: string; owner?: boolean }[]
  services: readonly { id: number; name: string | null }[]
  /** The services of the Casa the form was filled from, by name. */
  householdServices?: readonly string[]
  similar: readonly string[]
  label?: FilterLabel
  /** The Painel's steps off their default, as the bar says them. */
  panel?: readonly string[]
  /** The tag picker's chips, as the bar says them. */
  tags?: readonly string[]
}

const text = (data: FormData, name: string) => {
  const value = data.get(name)
  return typeof value === 'string' ? value.trim() : ''
}

function whoOf(data: FormData, context: StepContext): string | null {
  const names = presentOf(data).map((slug) => {
    const person = context.people.find((p) => p.person === slug)
    return person?.owner ? REQUEST_STEPS.you : (person?.name ?? slug)
  })
  return names.length === 0 ? null : REQUEST_STEPS.people(names)
}

/** The list filters of `groups` as the Galeria names them ("Drama",
 * "sem Terror"); the ones the page has no name for, counted. */
function filtersIn(
  data: FormData,
  groups: readonly string[],
  context: StepContext,
): string[] {
  const wanted = new Set(groups)
  const on = activeFilters(listStateOf(fieldsOf(data), SESSION_PARAMS)).filter(
    (filter) => wanted.has(filter.group),
  )
  const named: string[] = []
  let unnamed = 0
  for (const filter of on) {
    const name = context.label?.(filter.group, filter.value) ?? null
    if (name === null) unnamed += 1
    else if (filter.group === 'moods')
      // The Clima step's words (#1556): "só leve", "nada de assustador".
      named.push(LIST_FILTERS.sessionMoodOf(name, filter.state))
    else named.push(filter.state === 'exclude' ? ADJUST.excluded(name) : name)
  }
  return unnamed > 0 ? [...named, SESSIONS.form.night.filters(unnamed)] : named
}

/** Clima: the Climas that puxam, or "só leve e pra rir" with "Só esses
 * climas" on (#1580), then each nada de. */
function climaLine(data: FormData): string[] {
  const sides = listStateOf(fieldsOf(data), SESSION_PARAMS).moods ?? {}
  const of = (side: 'include' | 'exclude') =>
    Object.entries(sides)
      .filter(([, said]) => said === side)
      .map(([mood]) => mood)
  const only = of('include')
  const onlySet = new Set(only)
  const pulled = [...new Set(data.getAll('climas').map(String))].filter(
    (mood) => !onlySet.has(mood),
  )
  return [
    ...(only.length > 0 ? [REQUEST_STEPS.clima.onlyLine(only)] : []),
    ...pulled,
    ...of('exclude').map((mood) => LIST_FILTERS.sessionMoodOf(mood, 'exclude')),
  ]
}

function whereOf(data: FormData, context: StepContext): string[] {
  const streaming = filtersIn(data, ['services'], context)
  const { offers } = galleryParts(data)
  const extra = offers === null ? [] : [offers]
  if (data.get('so-o-que-temos') !== 'sim') return [...streaming, ...extra]
  const chosen = data.getAll('servico').map(Number)
  const names =
    context.householdServices ??
    chosen.map(
      (id) => context.services.find((s) => s.id === id)?.name ?? String(id),
    )
  return [REQUEST_STEPS.where(names), ...streaming, ...extra]
}

function limitsLine(data: FormData): string[] {
  const { night } = SESSIONS.form
  const child = text(data, 'crianca') || text(data, PRESENT_CHILD)
  const rating = text(data, 'nota-minima')
  const votes = text(data, 'votos-minimos')
  const triggers = text(data, 'gatilhos')
    .split(',')
    .map((t) => t.trim())
    .filter((t) => t !== '')
  const unseen = data.get('sem-ja-visto') === 'sim'
  return [
    // On by default, and named when on (#1556): the line never says
    // "tanto faz" with a chip on.
    data.has(UNSEEN_SHOWN) ? (unseen ? night.unseen : night.seenToo) : null,
    data.has('sem-tristeza') ? night.noSad : null,
    data.has('sem-lento') ? night.noSlow : null,
    data.has('sem-violencia') ? night.noViolence : null,
    child === '' ? null : night.child(child),
    rating === '' ? null : night.minRating(Number(rating)),
    votes === '' ? null : night.minVotes(Number(votes)),
    triggers.length > 0 ? night.triggers(triggers) : null,
    data.has('so-das-listas') ? night.watchlistOnly : null,
  ].filter((item): item is string => item !== null)
}

/** Gênero e época: the genres, the decades and the years. */
function eraLine(data: FormData, context: StepContext): string[] {
  const year = (name: string) =>
    text(data, name) === '' ? null : Number(text(data, name))
  const [since, until] = [year('desde'), year('ate')]
  const state = listStateOf(fieldsOf(data), SESSION_PARAMS)
  const decades = Object.entries(state.decades ?? {})
    .filter(([, side]) => side === 'include')
    .map(([decade]) => Number(decade))
  const excluded = Object.entries(state.decades ?? {})
    .filter(([, side]) => side === 'exclude')
    .map(([decade]) => ADJUST.excluded(REQUEST_STEPS.decade(Number(decade))))
  return [
    ...filtersIn(data, ['genres'], context),
    decadesLine(decades),
    ...excluded,
    since === null && until === null
      ? null
      : SESSIONS.form.night.years(since, until),
  ].filter((item): item is string => item !== null)
}

export { ORIGIN_GROUPS }

/** Origem e prêmios: country, language, prize, curated list, saga, credits,
 * the top 250 and the Classificação indicativa. */
function originLine(data: FormData, context: StepContext): string[] {
  const { topRated, ageRating } = galleryParts(data)
  return [
    ...filtersIn(data, ORIGIN_GROUPS, context),
    ...[topRated, ageRating].filter((line) => line !== null),
  ]
}

function similarLine(data: FormData, context: StepContext): string[] {
  const people = data.getAll('com').map(String)
  const named = people.map((id) => context.label?.('people', id) ?? null)
  const known = named.filter((name): name is string => name !== null)
  const unknown = named.length - known.length
  return [
    context.similar.length > 0 ? SEED_GRID.summary(context.similar) : null,
    ...known.map((name) => `com ${name}`),
    unknown > 0 ? REQUEST_STEPS.withPeople(unknown) : null,
  ].filter((item): item is string => item !== null)
}

/** Each step's line in the summary, as the form holds it: what was asked,
 * or null when the step was left as "tanto faz". */
export function stepLines(
  data: FormData,
  context: StepContext,
): Record<Step, string | null> {
  const joined = (items: readonly string[]) =>
    items.length === 0 ? null : items.join(' · ')
  return {
    quem: whoOf(data, context),
    tipo: SESSIONS.form.kinds[data.get('tipo') === 'serie' ? 'serie' : 'filme'],
    clima: joined(climaLine(data)),
    parecido: joined(similarLine(data, context)),
    onde: joined(whereOf(data, context)),
    tempo:
      durationOf(
        Number(data.get('duracao')),
        Number(data.get('duracao-min')),
      ) || null,
    limites: joined(limitsLine(data)),
    genero: joined(eraLine(data, context)),
    origem: joined(originLine(data, context)),
    tags: joined([
      ...(context.tags ?? []),
      ...filtersIn(data, ['tags'], context).filter((tag) =>
        tag.startsWith(ADJUST.excluded('')),
      ),
    ]),
    painel: joined(context.panel ?? []),
    grupo: joined(choicesOf(data)),
  }
}

/** The step of the field a refusal is about, so the form comes back on
 * it; the summary for the rest (a Programa, the engine). */
const REFUSAL_STEPS: Readonly<Record<string, Step>> = {
  frase: 'quem',
  'frase-longa': 'quem',
  presentes: 'quem',
  pessoa: 'quem',
  duracao: 'tempo',
  'duracao-min': 'tempo',
  anos: 'genero',
  de: 'grupo',
  quantos: 'grupo',
  crianca: 'limites',
  nota: 'limites',
  votos: 'limites',
  servicos: 'onde',
  parecido: 'parecido',
  com: 'parecido',
}

export const refusalStep = (refusal: string): StepScreenId =>
  REFUSAL_STEPS[refusal] ?? 'resumo'

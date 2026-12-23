import { LIST_FILTERS } from './gallery-query'
import type { KeyboardEvent } from 'react'
import type { StepFlow } from './new-session'
import {
  DEFAULT_SESSION_OFFERS,
  PRESENT_CHILD,
  SESSION_OFFERS,
  UNSEEN_SHOWN,
  type SessionOffer,
  STEPS,
  type Step,
  type StepScreenId,
  type SessionRequestForm,
  type FeedbackRefusal,
} from '#/content/session-request'
import {
  SESSION_PARAMS,
  fieldsOf,
  listStateOf,
  ORIGIN_GROUPS,
  type ListState,
  LIST_GROUPS,
  listFieldsOf,
  listStateOfFilters,
} from '#/content/gallery-search'
import { activeFilters, type FilterState } from './ds/filter-state'
import { SESSIONS } from './billboard-lines'
import type {
  PanelSlider,
  PopularTag,
  TagMatch,
  SeenReaction,
} from '@filmes/engine'
import { capitalized, DJ_PANEL } from './household-settings'
import { WATCH } from './service-ids'
import {
  ASK_FILM,
  ASK_GROUPS,
  timeOf,
  type AskGroup,
} from '@filmes/finder/ask-words'
import { starsLabel } from '@filmes/finder/stars'
import type { SessionLinkView } from '#/platform/session-link'
import { openStorage } from './billboard-marks'
import { listed as inWords } from './dates'

// What a Programa (#402) or a Casa's Padrões (#489) mark, in one line, as the bar says the night: "leve, pra rir ·
// nada assustador · com criança". A Casa's Painel steps (#505) lead it, as the Painel's line has them.

/** The label of each slider's step off its default ("Desconhecido"), in
 * the Painel's order. */
export function movedSteps(
  sliders: readonly PanelSlider[],
  steps: Readonly<Record<string, number>> | undefined,
): string[] {
  return sliders.flatMap((slider) => {
    const step = steps?.[slider.name] ?? slider.defaultStep
    const label = slider.steps[step - 1]?.label
    return step === slider.defaultStep || label === undefined
      ? []
      : [capitalized(label)]
  })
}

/** The fields a Programa or a Casa marks. */
type PresetSummaryFields = {
  readonly moods?: readonly string[]
  readonly noMoods?: readonly string[]
  /** `false` on a form only: off tonight (#1116). */
  readonly child?: number | false
  readonly maxDuration?: number
  readonly since?: number
  readonly until?: number
  readonly language?: string
  readonly unseen?: boolean
  readonly noSlow?: boolean
  readonly noViolence?: boolean
  readonly noSad?: boolean
  readonly onlyOurs?: object
  /** The Painel's steps off the default, by slider (#505). */
  readonly panel?: Readonly<Record<string, number>>
}

/** "até 2h", "pelo menos 1h30" (#540), "de 1h30 a 2h"; null with no
 * minutes. */
const durationOf = (max: number | undefined, min?: number) => {
  const [most, least] = [timeOf(max), timeOf(min)]
  if (most && least) return `de ${least} a ${most}`
  if (least) return `pelo menos ${least}`
  return most && `até ${most}`
}

/** What a Programa marks, as the bar says the night: the Painel's steps
 * of `sliders`, its Climas, then its Restrições ("Desconhecido · leve, pra
 * rir · nada assustador · com criança"). */
export function presetSummary(
  fields: PresetSummaryFields,
  sliders: readonly PanelSlider[] = [],
): string {
  const { night, presetSummary: said } = SESSIONS.form
  return [
    ...movedSteps(sliders, fields.panel),
    fields.moods && fields.moods.length > 0 ? fields.moods.join(', ') : null,
    fields.noMoods && fields.noMoods.length > 0
      ? night.noMoods(fields.noMoods)
      : null,
    typeof fields.child !== 'number' ? null : night.child(String(fields.child)),
    durationOf(fields.maxDuration),
    fields.since === undefined ? null : said.since(fields.since),
    fields.until === undefined ? null : said.until(fields.until),
    fields.language === undefined ? null : said.language(fields.language),
    fields.noSlow ? night.noSlow : null,
    fields.noViolence ? night.noViolence : null,
    fields.noSad ? night.noSad : null,
    fields.unseen ? night.unseen : null,
    fields.unseen === false ? night.seenToo : null,
    fields.onlyOurs ? night.onlyOurs : null,
  ]
    .filter((item): item is string => item !== null)
    .join(' · ')
}

// Whether the form still asks what a Programa set (#1103): its chip stays marked while it does. The child's age
// refines the Programa, so any age holds a Programa that asks for a child.

const includes = (
  set: readonly string[] | undefined,
  now: readonly string[] | undefined,
) => {
  const asked = new Set(now)
  return (set ?? []).every((value) => asked.has(value))
}

const same = <T>(set: T | undefined, now: T | undefined) =>
  set === undefined || set === now

const flag = (set: boolean | undefined, now: boolean | undefined) =>
  set === undefined || set === (now === true)

/** Whether `now`, the form as it is, still asks every field `preset`
 * sets. */
export function presetHolds(
  preset: PresetSummaryFields,
  now: PresetSummaryFields,
): boolean {
  return (
    includes(preset.moods, now.moods) &&
    includes(preset.noMoods, now.noMoods) &&
    (preset.child === undefined || typeof now.child === 'number') &&
    same(preset.maxDuration, now.maxDuration) &&
    same(preset.since, now.since) &&
    same(preset.until, now.until) &&
    same(preset.language, now.language) &&
    // "Só filmes que ninguém viu" is on unless turned off (#996).
    (preset.unseen === undefined || preset.unseen === (now.unseen !== false)) &&
    flag(preset.noSlow, now.noSlow) &&
    flag(preset.noViolence, now.noViolence) &&
    flag(preset.noSad, now.noSad) &&
    (preset.onlyOurs === undefined || now.onlyOurs !== undefined) &&
    Object.entries(preset.panel ?? {}).every(
      ([slider, step]) => now.panel?.[slider] === step,
    )
  )
}

export const REQUEST_STEPS = {
  /** "Passo 3 de 12", over each question. */
  place: (n: number, of: number) => `Passo ${n} de ${of}`,
  summaryPlace: 'Resumo',
  back: 'Voltar',
  next: 'Continuar',
  /** The last step's way on: to the summary. */
  toSummary: 'Ver o resumo',
  /** The summary's word for a step left as it was. */
  any: 'Tanto faz',
  /** The line under the chip that filled the request (#1504). */
  filled: {
    household: (name: string) =>
      `${name} preencheu o pedido. Confira ou mude o que quiser.`,
    preset: (name: string) =>
      `O Programa ${name} preencheu o pedido. Confira ou mude o que quiser.`,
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
    hint: ASK_FILM.moodHint,
    stateOf: (mood: string, state: 'include' | 'exclude') =>
      state === 'include' ? mood : `nada de ${mood}`,
    only: 'Só esses climas',
    onlyHint: (moods: readonly string[]) =>
      `Fica só o filme de ${inWords(moods, 'ou')}.`,
    /** The summary's line with the switch on: "só leve e pra rir". */
    onlyLine: (moods: readonly string[]) => `só ${inWords(moods)}`,
  },
  /** The ways to fill the request at once (#2956). */
  shortcuts: 'Preencher com uma frase ou um Programa',
  clear: 'Limpar',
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
  people: (names: readonly string[]) => inWords(names),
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
      return `conta ${inWords(said)}`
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

/** Enter in a field of Pedir filme never opens the Session half filled: in
 * the sentence it reads it, in a Programa's name it saves it, and the
 * searches keep their own (#2956). */
export function askEnter(event: KeyboardEvent<HTMLFormElement>) {
  if (event.key !== 'Enter') return
  const target = event.target as HTMLElement
  if (!(target instanceof HTMLInputElement)) return
  if (target.name === 'buscar' || target.name === 'pessoa-nova') return
  if (target.getAttribute('role') === 'combobox') return
  event.preventDefault()
  const button = { pedido: 'ler', 'programa-nome': 'salvar-programa' }[
    target.name
  ]
  if (button)
    target.form
      ?.querySelector<HTMLButtonElement>(`button[name="${button}"]`)
      ?.click()
}

// The Década of Pedir filme's Gênero e época step (#1506, #1531, map #1503) is the list filters' decades
// (`filters.include.decades` and `exclude`, #988), the Galeria's three-state chips (#1556). Here, how the summary
// says the ones included.

const short = (decade: number) =>
  decade < 2000 ? String(decade).slice(2) : String(decade)

/** The decades as the summary says them: "anos 80", "anos 80 e 90",
 * "anos 70, 80 e 2000"; null with none. */
export function decadesLine(decades: readonly number[]): string | null {
  const sorted = [...decades].sort((a, b) => a - b)
  if (sorted.length === 0) return null
  if (sorted.length === 1) return REQUEST_STEPS.decade(sorted[0] as number)
  const words = sorted.map(short)
  return `anos ${inWords(words)}`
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

// The Restrições a request form asks for so far, read from its fields: the night on the bar by Recomendar (#272) and
// the summary's lines (#1531).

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

// What the request's form says in words: the pieces of the night line by Recomendar and of the summary, read from the
// form's data.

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

// The request step by step (#1480, map #1209), Editar o pedido's alone since #2956: the request's form as twelve questions, one per screen, then the
// summary, a line per step (#1531, map #1503: every Galeria filter but the order has a step, and there is no
// Ajustar). The steps are only where a field shows: every field is still the one form's, under the name it always
// posted, so the summary of Editar o pedido (#1481) reads the same lines from its own form.

export { STEPS, type Step, type StepScreenId } from '#/content/session-request'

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

/** What each step asks, as the form holds it, an item each. */
function stepItems(
  data: FormData,
  context: StepContext,
): Record<Exclude<Step, 'quem' | 'tipo' | 'tempo'>, readonly string[]> {
  return {
    clima: climaLine(data),
    parecido: similarLine(data, context),
    onde: whereOf(data, context),
    limites: limitsLine(data),
    genero: eraLine(data, context),
    origem: originLine(data, context),
    tags: [
      ...(context.tags ?? []),
      ...filtersIn(data, ['tags'], context).filter((tag) =>
        tag.startsWith(ADJUST.excluded('')),
      ),
    ],
    painel: context.panel ?? [],
    grupo: choicesOf(data),
  }
}

const joinedItems = (items: readonly string[]) =>
  items.length === 0 ? null : items.join(' · ')

/** Each step's line in the summary, as the form holds it: what was asked,
 * or null when the step was left as "tanto faz". */
export function stepLines(
  data: FormData,
  context: StepContext,
): Record<Step, string | null> {
  const items = stepItems(data, context)
  return {
    quem: whoOf(data, context),
    tipo: SESSIONS.form.kinds[data.get('tipo') === 'serie' ? 'serie' : 'filme'],
    clima: joinedItems(items.clima),
    parecido: joinedItems(items.parecido),
    onde: joinedItems(items.onde),
    tempo:
      durationOf(
        Number(data.get('duracao')),
        Number(data.get('duracao-min')),
      ) || null,
    limites: joinedItems(items.limites),
    genero: joinedItems(items.genero),
    origem: joinedItems(items.origem),
    tags: joinedItems(items.tags),
    painel: joinedItems(items.painel),
    grupo: joinedItems(items.grupo),
  }
}

/** Mais ajustes of Pedir filme (#2956): each group's line, null when
 * nothing in it was set, and how many are set in all. "Só filmes que
 * ninguém viu" comes on, so it is in the line and not in the count; the
 * shortest time is a limit here. */
export function askMore(
  data: FormData,
  context: StepContext,
): { lines: Record<AskGroup, string | null>; set: number } {
  const items = stepItems(data, context)
  const least = durationOf(undefined, Number(data.get('duracao-min')))
  const groups = {
    ...items,
    limites: least ? [...items.limites, least] : items.limites,
  }
  const { unseen } = SESSIONS.form.night
  return {
    lines: Object.fromEntries(
      ASK_GROUPS.map((group) => [group, joinedItems(groups[group])]),
    ) as Record<AskGroup, string | null>,
    set: ASK_GROUPS.flatMap((group) => groups[group]).filter(
      (item) => item !== unseen,
    ).length,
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

// The tag picker's words (#588). The tags' names and pt-BR labels come from the engine (`searchTags`, `popularTags`),
// never from here.

export const TAG_PICKER = {
  label: 'Subgênero ou tag',
  placeholder: 'assalto, loop temporal, distopia…',
  /** Under the field: what a tag picked here does. */
  hint: 'Puxa a ordem.',
  /** In Pedir filme's Tags step (#1556), over the Tag group of the list
   * filters, which keeps only a tag or takes one out. */
  stepHint:
    'Puxa a ordem. Para ficar só com uma tag, ou tirar uma, toque nela em Tag, logo abaixo.',
  popular: 'Populares',
  searching: 'buscando…',
  none: 'Nenhuma tag com esse nome.',
  short: 'Digite pelo menos 2 letras.',
  failed: 'Não deu para buscar as tags agora. Tente de novo daqui a pouco.',
  add: (label: string) => `Pôr ${label}`,
  remove: (label: string) => `Tirar ${label}`,
} as const

// The tag picker's chips (#588): the tags the Dono chose, as the Painel keeps them (`usePanel`) and the summary line
// says them.

/** A chosen tag: its English name (what the engine takes) and how it
 * reads. The tags that keep only their films are the filter sheet's
 * (#989), not chips. */
export type TagChip = {
  readonly name: string
  readonly label: string
}

/** How a tag reads: its pt-BR label, else its name. */
export const labelOf = (tag: Pick<TagMatch, 'name' | 'label'>) =>
  tag.label ?? tag.name

/** The chips a request asked for, labelled by the popular tags when one
 * of them is the tag; a tag that keeps only its films is on the filter
 * sheet instead. */
export function startingTags(
  asked: { tags?: readonly string[]; onlyTags?: readonly string[] },
  popular: readonly PopularTag[],
): TagChip[] {
  const only = new Set(asked.onlyTags)
  const names = [...new Set(asked.tags ?? [])].filter((n) => !only.has(n))
  return names.map((name) => {
    const known = popular.find((tag) => tag.name === name)
    return { name, label: known ? labelOf(known) : name }
  })
}

/** The summary line's items for the chips: "heist". */
export const tagsSummary = (chips: readonly TagChip[]) =>
  chips.map((chip) => chip.label)

/** Só o que temos on the forms (#500). */
export const ONLY_OURS = {
  /** The Onde step's two ways (#1581): Tanto faz, Só o que temos. */
  where: 'Onde vocês vão assistir',
  any: 'Tanto faz',
  chip: 'Só o que temos',
  /** Over what Só o que temos holds, never with Tanto faz (#1645). */
  lead: 'Só entram os filmes que esses serviços têm.',
  /** Under the chip, with the Casa's services: "Netflix e Max, da Casa do
   * Bruno". */
  fromHousehold: (services: readonly string[], household: string) =>
    `${onlyOursOpenListed(services)}, da ${household}`,
  /** Under the chip, with no Casa that has services. */
  pickLead: 'Marque os serviços que vocês têm. Vale só para esta Sessão.',
  picker: 'Serviços desta Sessão',
  /** A service TMDB's list does not name now. */
  unknownName: (id: number) => `serviço ${id}`,
  /** TMDB's list did not open, and there is nothing marked to show. */
  noList:
    'Não deu para abrir a lista de serviços agora. Tente de novo daqui a pouco.',
  /** On the Casa's Padrões: the services are the Casa's. */
  householdLead: 'usa os Serviços da Casa',
  /** JustWatch's credit wherever its data shows (#482). */
  attribution: WATCH.attribution,
} as const

/** "Netflix", "Netflix e Max", "Netflix, Max e Globoplay". */
function onlyOursOpenListed(names: readonly string[]): string {
  if (names.length <= 1) return names.join('')
  return `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`
}

/** Whether the Onde step opens on Só o que temos for what the request
 * filters already: a service in or out, an offer type. */
export const oursOpen = (
  filters: { readonly state: FilterState },
  asked: { readonly filters?: { readonly offerTypes?: readonly unknown[] } },
) =>
  filters.state.services !== undefined ||
  (asked.filters?.offerTypes?.length ?? 0) > 0

type Asked = Partial<
  Pick<
    SessionRequestForm,
    'filters' | 'onlyMoods' | 'noMoods' | 'onlyTags' | 'withPeople'
  >
>

/** The sheet's state of a request: its list filters, and the Restrições
 * the sheet stands for (Só de and Nada de a Clima, Só de a tag, Com
 * fulano). */
export function sessionListState(asked: Asked): ListState {
  const state: Record<string, Record<string, 'include' | 'exclude'>> = {
    ...listStateOfFilters(asked.filters),
  }
  const put = (
    group: string,
    values: readonly string[] | undefined,
    side: 'include' | 'exclude',
  ) => {
    for (const value of values ?? []) {
      state[group] = { ...state[group], [value]: side }
    }
  }
  put('moods', asked.onlyMoods, 'include')
  put('tags', asked.onlyTags, 'include')
  put('people', asked.withPeople, 'include')
  // Excluded last: a value both ways is excluded, as the parser reads it.
  put('moods', asked.noMoods, 'exclude')
  return state
}

/** The names the sheet's fields post under. */
const LIST_NAMES: ReadonlySet<string> = new Set(
  LIST_GROUPS.flatMap((group) => [
    SESSION_PARAMS[group].include,
    SESSION_PARAMS[group].exclude,
  ]),
)

/** A form's `data` with the sheet's fields of `asked` in place of its own:
 * the edit form as it came before the Cartaz filled a list filter in
 * (#1221). */
export function withListsOf(data: FormData, asked: Asked): FormData {
  const out = new FormData()
  for (const [name, value] of data)
    if (!LIST_NAMES.has(name)) out.append(name, value)
  for (const [name, value] of listFieldsOf(
    sessionListState(asked),
    SESSION_PARAMS,
  ))
    out.append(name, value)
  return out
}

// "Por causa de" (#1116): the youngest child among the Presentes a form has marked, for the child Restrição's box.

/** A Pessoa the form offers, with her age when she is a child. */
export type ChildPerson = {
  readonly person: string
  readonly name: string
  readonly childAge?: number
  readonly childBirthYear?: number
}

/** The youngest child marked: her age, her name and, when known, the year
 * she was born. */
export type YoungestChild = { age: number; name: string; birthYear?: number }

/** The youngest child among `present` (slugs), with her name; null with
 * none. On a tie, the first offered. */
export function youngestPresent(
  people: readonly ChildPerson[],
  present: readonly string[],
): YoungestChild | null {
  const marked = new Set(present)
  let youngest: YoungestChild | null = null
  for (const p of people)
    if (
      p.childAge !== undefined &&
      marked.has(p.person) &&
      (youngest === null || p.childAge < youngest.age)
    )
      youngest = {
        age: p.childAge,
        name: p.name,
        ...(p.childBirthYear !== undefined && { birthYear: p.childBirthYear }),
      }
  return youngest
}

export const FEEDBACK = {
  /** The way back names where it goes (#1358): the Sessão. */
  back: 'Sessão',
  unavailable: 'Não deu para abrir a Sessão. O erro ficou registrado.',

  form: {
    title: 'Contar como foi',
    unknown: 'Não encontrei essa Sessão.',
    unknownLead: 'O endereço pode estar errado, ou a Sessão é de outro Dono.',
    /** The Session was told already (#272): what they saw, and the way to
     * it. */
    told: (title: string | null) =>
      title === null
        ? 'Esta Sessão já foi contada: não viram nada da prateleira.'
        : `Esta Sessão já foi contada: viram ${title}.`,
    /** The film they saw is not in the Catálogo (#1034). */
    toldOutside: 'Esta Sessão já foi contada: viram um filme fora do Catálogo.',
    toSession: 'Ver a Sessão',
    /** A Dono who was there corrects a told Session (#344). */
    correct: 'Corrigir o que contei',
    correctTitle: 'Corrigir o que contei',
    correctLead:
      'Mude o que precisar e grave. No Trakt, só muda o que você mudou.',
    correctSubmit: 'Gravar a correção',
    toList: 'Ver Sessões',
    label: 'Contar como foi',
    /** Said to one when the Session had one Presente (#272). */
    film: (alone: boolean) =>
      alone ? 'O que você viu?' : 'O que vocês viram?',
    other: 'Outro filme',
    /** The films that left the shelf in a redo (#272), under one folded
     * line (#1036, #1452). */
    earlierFolded: (n: number) => `Também passaram pela prateleira (${n})`,
    search: 'Título ou ID do IMDb',
    nothing: (alone: boolean) => (alone ? 'Não vi nada' : 'Não vimos nada'),
    reactions: (alone: boolean) =>
      alone ? 'O que você achou?' : 'O que cada um achou?',
    /** Alone, nothing about the others (#346). */
    reactionsLead: (alone: boolean) =>
      alone
        ? 'Toque nas estrelas para dar a sua nota. Sem reação, o filme fica só como Já visto.'
        : 'Toque nas estrelas para dar a nota. Para os outros, a nota ou só se gostou. Sem reação, o filme fica só como Já visto.',
    /** The Dono who looks, in her row, as the Cartaz says her (#346). */
    you: 'Você',
    ownRatingLabel: 'Sua nota',
    ownComment: 'Seu comentário',
    reaction: 'Reação',
    none: 'sem reação',
    noRating: 'sem nota',
    /** Folds the Relato under the Nota: one scale per row (#1074). */
    noRatingKnown: 'não sei a nota',
    /** Her own Nota from Como foi, kept as hers (#1074). */
    theirOwn: (name: string, rating: number) =>
      `${name} deu ${starsLabel(rating)} pelo Como foi.`,
    /** Another film chosen over a Feedback Como foi wrote (#1452): only
     * the form counts (#1074), so her Nota goes. `film` is the film she
     * rated, when the shelf has it; `chosen`, what the form records. */
    dropsTheirOwn: (
      name: string,
      rating: number,
      film: string | null,
      chosen: string,
    ) =>
      `${name} deu ${starsLabel(rating)}${film ? ` a ${film}` : ''} pelo Como foi; gravar com ${chosen} apaga essa nota.`,
    /** What the form records when no title is at hand: "outro filme". */
    anotherFilm: 'outro filme',
    ratingLabel: (name: string) => `Nota de ${name}`,
    reports: 'Relato',
    comment: 'Comentário',
    openComment: 'comentar',
    submit: 'Gravar e fechar a Sessão',
    submitting: 'Salvando…',
    /** Under Gravar while no film is marked (#1358): it stays off. */
    pickFirst: (alone: boolean) =>
      alone
        ? 'Escolha o que você viu, ou “Não vi nada”, para gravar.'
        : 'Escolha o que vocês viram, ou “Não vimos nada”, para gravar.',
    /** The bar's button asks before it records (#936). */
    confirm: 'Gravar e fechar a Sessão?',
    confirmLead:
      'Depois de gravar, a Sessão fecha. Se algo sair errado, “Corrigir o que contei” troca o que foi gravado.',
    confirmSubmit: 'Sim, gravar e fechar',
    confirmCorrect: 'Gravar a correção?',
    confirmCorrectLead: 'O que estava gravado dá lugar ao que está aqui.',
    confirmCorrectSubmit: 'Sim, gravar a correção',
    confirmBack: 'Voltar ao formulário',
  },

  /** A Sessão of séries (#523): what the Contar says of a show and its
   * episodes where it says film. */
  show: {
    other: 'Outra série',
    episode: (alone: boolean) =>
      alone ? 'Até qual episódio você viu?' : 'Até qual episódio vocês viram?',
    episodeLead: (alone: boolean) =>
      alone
        ? 'Fica visto do primeiro episódio que você ainda não tinha visto até este.'
        : 'Fica visto, para cada um, do primeiro episódio que nem todos tinham visto até este.',
    episodeLabel: 'Último episódio visto',
    episodeOption: (code: string | null, title: string) =>
      code === null ? title : `${code} · ${title}`,
    reactionsLead: (alone: boolean) =>
      alone
        ? 'A nota vai para o último episódio. Sem reação, os episódios ficam só como vistos.'
        : 'A nota vai para o último episódio. Para os outros, a nota ou só se gostou. Sem reação, os episódios ficam só como vistos.',
    refusals: {
      filme:
        'Escolha a série que vocês viram, outra série ou “não vimos nada”.',
      desconhecido:
        'Nenhuma série do Catálogo tem esse título. Confira o nome ou use o ID do IMDb (tt…).',
      ambiguo:
        'Mais de uma série tem esse título. Ponha o ano entre parênteses ou use o ID do IMDb (tt…).',
    } satisfies Partial<Record<FeedbackRefusal, string>>,
  },

  satisfaction: {
    title: 'Satisfação',
    lead: 'Quem gostou menos dos últimos filmes pesa mais na próxima Sessão do grupo.',
    empty: 'Ninguém deste grupo está atrás dos outros agora.',
  },

  refusals: {
    filme: 'Escolha o filme que vocês viram, outro filme ou “não vimos nada”.',
    comentario:
      'O comentário vai junto da Nota ou do Relato. Dê uma reação a quem comentou.',
    nada: 'Tire as Notas e os Relatos para gravar “Não vimos nada”.',
    desconhecido:
      'Nenhum filme do Catálogo tem esse título. Confira o nome ou use o ID do IMDb (tt…).',
    ambiguo:
      'Mais de um filme tem esse título. Ponha o ano entre parênteses ou use o ID do IMDb (tt…).',
    pedido: 'Um valor do formulário não vale. Confira e grave de novo.',
    fechada: 'Esta Sessão já está fechada.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar. O erro ficou registrado.',
  } satisfies Record<FeedbackRefusal, string>,
} as const

// The Escolha de grupo's words (#415): the Presente's screen on the Link da Sessão, before the Perguntas par a par,
// and her line in the Dono's section on the Session's page.
export const GROUP_PICK = {
  title: 'Qual destes grupos tem mais a sua cara?',
  /** A Dona decides for herself: no one else to name (#1214). */
  lead: (owner: string | null, max: number, dona = false) =>
    dona
      ? `Escolha de 1 a ${max} grupos pelos filmes, ou Nenhum. Depois vêm as perguntas de um filme contra outro.`
      : `Escolha de 1 a ${max} grupos pelos filmes, ou Nenhum. ${owner ?? 'Quem abriu a Sessão'} vê a resposta e decide se vira gosto. Depois vêm as perguntas de um filme contra outro.`,
  legend: 'Grupos de filmes',
  /** On the bar at the foot (#1099): short, the screen reader hears
   * `pickedSr` after it. */
  picked: (n: number, max: number) => `${n} de ${max}`,
  pickedSr: ' grupos escolhidos',
  send: 'Pronto',
  none: 'Nenhum',
  failed: (max: number) =>
    `Não deu para guardar. Escolha de 1 a ${max} grupos ou toque em “Nenhum”.`,
  /** The pairs' page, right after Pronto (#1099). */
  kept: 'Grupos guardados.',
  back: 'Voltar aos filmes',
  /** The Dono's section: the group and its films. */
  chose: (group: string, films: string) =>
    `Escolheu o grupo ${group}: ${films}`,
} as const

// The Perguntas par a par's words (#181, #275): the Presente's page on the Link da Sessão and the Dono's section on
// the Session's page.
export const PAIRWISE = {
  invite: 'Responder perguntas de gosto',
  title: 'Qual dos dois você gostou mais?',
  /** A Dona decides for herself whether her answers become taste: she is
   * not told someone else does (#1214). */
  lead: (owner: string | null, dona = false) =>
    dona
      ? 'Toque no filme que você gostou mais, se viu os dois.'
      : `Toque no filme que você gostou mais, se viu os dois. ${owner ?? 'Quem abriu a Sessão'} vê as respostas e decide se viram gosto.`,
  progress: (n: number, total: number) => `Pergunta ${n} de ${total}`,
  /** While her answer goes (#1037): the tap shows it was taken, so she
   * does not tap again on a pair that is leaving. */
  saving: 'Guardando…',
  canStop: 'Pode parar quando quiser.',
  skip: 'Não vi um dos dois',
  failed: 'Não deu para guardar essa resposta. Responda a pergunta abaixo.',
  doneTitle: 'Obrigado!',
  done: (owner: string | null, dona = false) =>
    dona
      ? 'Suas respostas foram guardadas.'
      : `${owner ?? 'Quem abriu a Sessão'} vê suas respostas e decide se viram gosto.`,
  noneTitle: 'Nenhuma pergunta agora',
  none: 'Não há perguntas para você agora.',
  unavailable:
    'Não deu para abrir as perguntas agora. Tente de novo daqui a pouco.',
  back: 'Voltar aos filmes',
  film: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  owner: {
    /** In plain words (#966): what each one said, and whether it goes
     * into her taste. */
    title: 'O que responderam pelo link',
    lead: 'Pelo link, cada um contou o que já viu e do que gosta. Grave para usar nas próximas listas, ou descarte.',
    prefers: (chosen: string, other: string) => `Preferiu ${chosen} a ${other}`,
    saw: (film: string, reaction: SeenReaction) =>
      'Viu e ' +
      {
        love: 'gostou muito de ',
        like: 'gostou de ',
        dislike: 'não gostou de ',
        hate: 'odiou ',
      }[reaction] +
      film,
    record: (name: string) => `Gravar no gosto de ${name}`,
    discard: 'Descartar',
    sending: 'Salvando…',
  },
} as const

// The Painel's Conhecido do gosto ↔ Descoberta (#488) said in films of the list, not in a share (#1424): "Arriscar: 2
// de 5 filmes", not "40% de apostas". The engine gives `round(share × films asked)` slots to the Apostas, the half
// up, and its default step keeps the one Aposta of always; the first step, none, keeps its own words.

/** How many films a Recomendação lists when the request does not say:
 * `[recommendation] size` of config/weights.toml. */
const DEFAULT_SIZE = 5

/** The films the form asks: its "Quantos filmes", or the default. */
export function listSizeOf(data: FormData | null): number {
  const asked = Number(data?.get('quantos'))
  return Number.isInteger(asked) && asked > 0 ? asked : DEFAULT_SIZE
}

/** The sliders with the discovery's steps said for a list of `size`. */
export function withListSize(
  sliders: readonly PanelSlider[],
  size: number,
): PanelSlider[] {
  return sliders.map((slider) =>
    slider.name !== 'discovery'
      ? slider
      : {
          ...slider,
          steps: slider.steps.map((step, i) => {
            if (step.value === 0) return step
            const bets =
              i + 1 === slider.defaultStep
                ? 1
                : Math.floor(step.value * size + 0.5)
            return { ...step, label: DJ_PANEL.risk(Math.min(bets, size), size) }
          }),
        },
  )
}

type Film = SessionLinkView['films'][number]

/** Her Votos are in once any film has one (#939). */
export const hasVoted = (films: readonly Pick<Film, 'mine'>[]) =>
  films.some((f) => f.mine !== null)

export const REQUEST_CHOICES = {
  /** After the kind in Editar o pedido: a redo keeps it (#512). */
  kindFixed: 'para trocar, abra outra Sessão',
} as const

type StoredControl = {
  name: string
  value: string
  checked?: boolean
}

export type RequestDraft = {
  controls: StoredControl[]
}

const keyOf = (owner: string) => `filmes-pedido:${owner}`
const listeners = new Set<() => void>()
let revision = 0
let clears = 0

const changed = () => {
  revision += 1
  for (const listener of listeners) listener()
}

const isRecord = (value: unknown): value is Record<string, unknown> =>
  typeof value === 'object' && value !== null && !Array.isArray(value)

export function parseRequestDraft(text: string | null): RequestDraft | null {
  try {
    const value: unknown = text === null ? null : JSON.parse(text)
    if (!isRecord(value) || !Array.isArray(value.controls)) return null
    const controls = value.controls.filter(
      (control): control is StoredControl =>
        isRecord(control) &&
        typeof control.name === 'string' &&
        typeof control.value === 'string' &&
        (control.checked === undefined || typeof control.checked === 'boolean'),
    )
    return { controls }
  } catch {
    return null
  }
}

const storedRequestDraft = (owner: string): string | null =>
  openStorage()?.getItem(keyOf(owner)) ?? null

export function subscribeRequestDraft(listener: () => void): () => void {
  listeners.add(listener)
  const onStorage = () => {
    revision += 1
    listener()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

export const requestDraftRevision = (): number => revision

/** The saved draft's text at a revision of the store: read again only
 * when the revision moves (a save as she types does not move it, so the
 * page does not read it again under her). The server's revision, -1, has
 * no draft: the storage is the browser's. */
export const requestDraftAt = (
  owner: string | undefined,
  at: number,
): string | null => (owner && at >= 0 ? storedRequestDraft(owner) : null)

/** Saves without `changed()`: the form itself writes this as she types,
 * and the page reading it again would remount the form under her. */
export function saveRequestDraft(owner: string, draft: RequestDraft): void {
  openStorage()?.setItem(keyOf(owner), JSON.stringify(draft))
}

export function clearRequestDraft(owner: string): void {
  openStorage()?.removeItem(keyOf(owner))
  clears += 1
  changed()
}

/** How many times a draft was cleared: an edit made before a clear is not
 * saved after it (the form unmounting once the Session opened). */
export const requestDraftClears = (): number => clears

export function mergeRequestDraft(
  draft: RequestDraft,
  additions: { similar?: string; people?: string },
): RequestDraft {
  const controls = [...draft.controls]
  const similar = [
    ...controls
      .filter((control) => control.name === 'parecido')
      .flatMap((control) => control.value.split(',')),
    ...(additions.similar ?? '').split(','),
  ].filter(Boolean)
  if (similar.length > 0) {
    const unique = [...new Set(similar)]
    const first = controls.findIndex((control) => control.name === 'parecido')
    for (let i = controls.length - 1; i >= 0; i--)
      if (controls[i]?.name === 'parecido') controls.splice(i, 1)
    controls.splice(first < 0 ? controls.length : first, 0, {
      name: 'parecido',
      value: unique.join(','),
    })
  }
  for (const person of (additions.people ?? '').split(',').filter(Boolean)) {
    if (
      !controls.some(
        (control) =>
          control.name === 'com' && control.value.split(',').includes(person),
      )
    )
      controls.push({ name: 'com', value: person })
  }
  return { ...draft, controls }
}

/** What the post carries beside the request: the step it left from and the
 * note it came from. */
const POST_ONLY = new Set(['passo', 'nota'])

/** What the form holds, to save as a draft: its fields, and the values that
 * a control of ours only gives as the form is read (`controlValues`), like the
 * list filters, Parecido com and the running time (#2870). */
export function controlsOf(form: HTMLFormElement): StoredControl[] {
  const fields = fieldControls(form)
  const held = fields.filter((field) => field.checked !== false)
  const given = [...new FormData(form)].flatMap(([name, value]) => {
    if (typeof value !== 'string' || POST_ONLY.has(name)) return []
    const at = held.findIndex(
      (field) => field.name === name && field.value === value,
    )
    if (at < 0) return [{ name, value }]
    held.splice(at, 1)
    return []
  })
  return [...fields, ...given]
}

function fieldControls(form: HTMLFormElement): StoredControl[] {
  return Array.from(form.elements).flatMap((element) => {
    if (
      !(element instanceof HTMLInputElement) &&
      !(element instanceof HTMLSelectElement) &&
      !(element instanceof HTMLTextAreaElement)
    )
      return []
    if (!element.name || element.disabled) return []
    if (element instanceof HTMLSelectElement && element.multiple)
      return Array.from(element.selectedOptions, (option) => ({
        name: element.name,
        value: option.value,
      }))
    return [
      {
        name: element.name,
        value: element.value,
        ...(element instanceof HTMLInputElement &&
          (element.type === 'checkbox' || element.type === 'radio') && {
            checked: element.checked,
          }),
      },
    ]
  })
}

function byName(controls: readonly StoredControl[]) {
  const groups = new Map<string, StoredControl[]>()
  for (const control of controls) {
    const group = groups.get(control.name) ?? []
    group.push(control)
    groups.set(control.name, group)
  }
  return groups
}

export function restoreControls(
  form: HTMLFormElement,
  controls: readonly StoredControl[],
): void {
  for (const [name, saved] of byName(controls)) {
    const fields = Array.from(form.elements).filter(
      (
        element,
      ): element is
        | HTMLInputElement
        | HTMLSelectElement
        | HTMLTextAreaElement =>
        (element instanceof HTMLInputElement ||
          element instanceof HTMLSelectElement ||
          element instanceof HTMLTextAreaElement) &&
        element.name === name,
    )
    if (fields.length === 0) continue
    if (fields[0] instanceof HTMLInputElement && fields[0].type === 'radio') {
      for (const field of fields)
        if (field instanceof HTMLInputElement)
          field.checked = saved.some(
            (entry) => entry.value === field.value && entry.checked !== false,
          )
    } else if (
      fields[0] instanceof HTMLInputElement &&
      fields[0].type === 'checkbox'
    ) {
      for (const [index, field] of fields.entries()) {
        if (!(field instanceof HTMLInputElement)) continue
        const entry = saved[index]
        if (entry) {
          field.value = entry.value
          // A click, not `checked`: shadcn's Checkbox draws what its hidden
          // input hears.
          if (field.checked !== (entry.checked ?? true)) field.click()
        }
      }
    } else if (fields[0] instanceof HTMLSelectElement && fields[0].multiple) {
      const selected = new Set(saved.map((entry) => entry.value))
      for (const field of fields) {
        if (field instanceof HTMLSelectElement)
          for (const option of Array.from(field.options))
            option.selected = selected.has(option.value)
      }
    } else {
      for (const [index, field] of fields.entries())
        field.value = saved[index]?.value ?? (index === 0 ? '' : field.value)
    }
    for (const field of fields) {
      field.dispatchEvent(new Event('input', { bubbles: true }))
      field.dispatchEvent(new Event('change', { bubbles: true }))
    }
  }
}

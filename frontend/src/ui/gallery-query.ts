import { ratingText } from './ds/nota'
import {
  nominateFromGallerySubmit,
  markSeenSubmit,
  toggleWatchlistSubmit,
  readGallery,
  readNominationSessions,
  readPosterMark,
  readRatingMode,
  readFilterItems,
  searchTagsFor,
} from '#/content/gallery'
import { useState } from 'react'
import {
  GALLERY_NOMINATE,
  type NominateAnswer,
  GALLERY_SEEN,
  type SeenAnswer,
  type SeenRefusal,
  type SeenSaid,
  type UndoToken,
  GALLERY_WATCHLIST,
  type WatchlistAnswer,
  type WatchlistRefusal,
  type RatingModeSearch,
  type GallerySearch,
  LIST_GROUPS,
  NOMINATED,
  type ListOptions,
  type ListState,
} from '#/content/gallery-search'
import type {
  GalleryFilm,
  GalleryPage,
  GalleryView,
  PosterMark,
  RatingModeView,
} from '#/platform/people'
import {
  queryOptions,
  type InfiniteData,
  type Query,
  type QueryClient,
} from '@tanstack/react-query'
import { cursorListQuery } from './social-queries'
import type { TitleKind } from './billboard-lines'
import type {
  SeenCheckFilm,
  SeenCheckSaga,
  BrowseOption,
  FilterItemField,
} from '@filmes/engine'
import type { FilterGroup, FilterOption } from './ds/filter-sheet'
import { searchCatalog } from './film-search'

export const LIST_FILTERS = {
  groups: {
    genres: 'Gênero',
    moods: 'Clima',
    decades: 'Década',
    services: 'Onde assistir',
    countries: 'País',
    languages: 'Idioma original',
    awards: 'Prêmio',
    curatedLists: 'Lista curada',
    tags: 'Tag',
    people: 'Diretor ou ator',
    sagas: 'Saga ou franquia',
    composers: 'Compositor',
    studios: 'Estúdio',
  },
  /** A decade as Explorar and Pedir filme both say it (#1556): "anos 90",
   * "anos 2000". */
  decadeOf: (year: number) =>
    year < 2000 ? `anos ${String(year).slice(2)}` : `anos ${year}`,
  nominees: (award: string) => `${award} (indicados)`,
  findTag: 'Buscar tag',
  findSaga: 'Buscar saga',
  findComposer: 'Buscar compositor',
  findStudio: 'Buscar estúdio',
  findPerson: 'Buscar diretor ou ator',
  /** The toast after a tap on the band took a filter out. */
  removed: (label: string) => `Tirei ${label}.`,
  removedExcluded: (label: string) => `Tirei sem ${label}.`,
  undo: 'Desfazer',
  /** The plain form's disclosure, before the script runs. */
  summary: (n: number) => (n === 0 ? 'Filtros' : `Filtros · ${n}`),
  /** The Clima group in Nova Sessão's and Editar o pedido's sheet: the
   * page's Clima chips pull the order, these keep or take out (#1040).
   * Only "Só de" and "Nada de" here (#1294), never the page's meaning. */
  sessionMoods: 'Só de um Clima, ou nada de um',
  /** A chip of it, on: "só leve", "nada de leve". */
  sessionMoodOf: (label: string, state: 'include' | 'exclude') =>
    state === 'include' ? `só ${label}` : `nada de ${label}`,
  /** Under it: the page's picks, which keep pulling. */
  sessionMoodsHint: (picked: readonly string[]) =>
    picked.length === 0
      ? 'Um toque deixa só o Clima, outro tira. Os Climas da página continuam puxando.'
      : `Na página: ${picked.join(', ')}. Os Climas da página continuam puxando; aqui, um toque deixa só o Clima, outro tira.`,
  servicesHint:
    'Assinatura, grátis ou com anúncios. Cada filme é conferido no serviço depois que você aplica, então a conta é um máximo. Dados: JustWatch.',
}

// The groups of the list filters' sheet (#989), from the engine's options and what the state has on. No value carries
// a count: the engine's options count the whole Catálogo, films and Séries together, and the sheet's button counts
// the selection, so the two disagreed (#1040).

/** The decades the sheet offers, the newest first. */
const DECADES = Array.from({ length: 11 }, (_, i) => 2020 - i * 10)

/** The names she learned since the page came: values a search found. */
export type Learned = Readonly<Record<string, Readonly<Record<string, string>>>>

const findTags = async (text: string): Promise<FilterOption[]> => {
  const answer = await searchTagsFor(text)
  return 'found' in answer
    ? answer.found.map((tag) => ({
        value: tag.name,
        label: tag.label ?? tag.name,
      }))
    : []
}

const findPeople = async (text: string): Promise<FilterOption[]> => {
  const answer = await searchCatalog(text, 'people')
  return answer && 'found' in answer
    ? answer.found.people.map((p) => ({ value: p.id, label: p.label }))
    : []
}

const findItems = (field: FilterItemField) => async (query: string) =>
  (await readFilterItems({ data: { field, query } })).map(({ id, label }) => ({
    value: id,
    label,
  }))

/** The searches that can also name a QID in a link. */
export const ITEM_SEARCHES: Readonly<
  Record<string, NonNullable<FilterGroup['search']>>
> = {
  people: { label: LIST_FILTERS.findPerson, find: findPeople },
  sagas: { label: LIST_FILTERS.findSaga, find: findItems('sagas') },
  composers: { label: LIST_FILTERS.findComposer, find: findItems('composers') },
  studios: { label: LIST_FILTERS.findStudio, find: findItems('studios') },
}

const browse = (options: readonly BrowseOption[]): FilterOption[] =>
  options.map((o) => ({ value: o.id, label: o.label }))

/** The words that stay as they are when "língua" goes: no masculine of
 * their own ("persa", "croata", "vietnamita"). */
const SAME_IN_BOTH = /(?:ita|ata|persa|maia)$/u

/** A word of a language's name said of "idioma", not of "língua" (#1556):
 * "turca" is "turco", "inglesa" "inglês", "alemã" "alemão", "espanhola"
 * "espanhol". */
const masculine = (word: string) => {
  if (SAME_IN_BOTH.test(word)) return word
  if (word.endsWith('esa')) return `${word.slice(0, -3)}ês`
  if (word.endsWith('ã')) return `${word.slice(0, -1)}ão`
  if (word.endsWith('ola')) return word.slice(0, -1)
  if (word.endsWith('a')) return `${word.slice(0, -1)}o`
  return word
}

/** A language as the chip says it (#1043): the Wikidata label without its
 * "língua", in lower case, so "Língua tâmil" is "tâmil" beside "inglês";
 * the words that agreed with "língua" in the masculine (#1556), so
 * "Língua turca" is "turco". */
const languageLabel = (label: string) => {
  const bare = label.replace(/^(?:língua|idioma)\s+/iu, '')
  const lower = bare.charAt(0).toLocaleLowerCase('pt-BR') + bare.slice(1)
  return bare === label ? lower : lower.split(' ').map(masculine).join(' ')
}

/** A label as a key: no case, no accent. */
const keyOf = (label: string) =>
  label
    .normalize('NFD')
    .replace(/\p{M}/gu, '')
    .toLocaleLowerCase('pt-BR')
    .trim()

/** What each group offers, before the values on are added. The tags leave
 * out what another group already offers by the same name: a prize, a
 * list, a genre or a Clima (#1043). */
function offered(
  options: ListOptions,
): Record<(typeof LIST_GROUPS)[number], FilterOption[]> {
  const taken = new Set(
    [
      ...options.genres.map((g) => g.label),
      ...options.moods,
      ...options.awards.map((a) => a.label),
      ...options.curatedLists.map((l) => l.label),
    ].map(keyOf),
  )
  return {
    genres: browse(options.genres),
    moods: options.moods.map((mood) => ({ value: mood, label: mood })),
    decades: DECADES.map((year) => ({
      value: String(year),
      label: LIST_FILTERS.decadeOf(year),
    })),
    services: options.services.map((s) => ({
      value: String(s.id),
      label: s.name,
    })),
    countries: browse(options.countries),
    languages: browse(options.languages).map((o) => ({
      ...o,
      label: languageLabel(o.label),
    })),
    awards: options.awards.map((a) => ({ value: a.id, label: a.label })),
    curatedLists: options.curatedLists.map((l) => ({
      value: l.id,
      label: l.label,
    })),
    tags: options.tags
      .map((t) => ({ value: t.name, label: t.label ?? t.name }))
      .filter((t) => !taken.has(keyOf(t.label))),
    people: [],
    sagas: [],
    composers: [],
    studios: [],
  }
}

/** A value's name when the group does not list it: one she found, an
 * award's nominees (an old link's `-indicado`), or the value itself. */
function nameOf(
  group: string,
  value: string,
  listed: readonly FilterOption[],
  learned: Learned,
): string {
  const found = listed.find((o) => o.value === value)?.label
  if (found !== undefined) return found
  if (learned[group]?.[value] !== undefined) return learned[group][value]
  if (group === 'awards' && value.endsWith(NOMINATED)) {
    const award = value.slice(0, -NOMINATED.length)
    return LIST_FILTERS.nominees(
      listed.find((o) => o.value === award)?.label ?? award,
    )
  }
  return value
}

/** The sheet's groups, each with the values on that it does not list (a
 * person, a tag found, an old link's value), so they show and can go. */
export function listGroups(
  options: ListOptions,
  state: ListState,
  learned: Learned = {},
  only: ReadonlyArray<(typeof LIST_GROUPS)[number]> = LIST_GROUPS,
): FilterGroup[] {
  const lists = offered(options)
  return only.map((group) => {
    const listed = lists[group]
    const missing = Object.keys(state[group] ?? {})
      .filter((value) => !listed.some((o) => o.value === value))
      .map((value) => ({
        value,
        label: nameOf(group, value, listed, learned),
      }))
    return {
      id: group,
      title: LIST_FILTERS.groups[group],
      options: [...missing, ...listed],
      ...(group === 'services' && {
        hint: LIST_FILTERS.servicesHint,
        uncounted: true,
      }),
      ...(group === 'tags' && {
        search: { label: LIST_FILTERS.findTag, find: findTags },
      }),
      ...(ITEM_SEARCHES[group] && { search: ITEM_SEARCHES[group] }),
    }
  })
}

/** A value's name when the groups know it, or null for an item known
 * only by its QID: the night line by Recomendar
 * (#1239). */
export const knownLabelIn =
  (groups: readonly FilterGroup[]) =>
  (group: string, value: string): string | null => {
    const label = labelIn(groups)(group, value)
    return ITEM_SEARCHES[group] && label === value ? null : label
  }

/** A value's name in the band, from the groups. */
export const labelIn =
  (groups: readonly FilterGroup[]) => (group: string, value: string) =>
    groups.find((g) => g.id === group)?.options.find((o) => o.value === value)
      ?.label ?? value

// The words of the Indicação (#506): the Link da Sessão's page where a Presente puts a film forward, its invitation,
// the Cartaz's sheet (#935) and the line on the film.

/** "Iara", "Iara e você", "Iara, Teo e você". */
const andNames = (names: readonly string[]) =>
  names.length <= 1
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`

export const NOMINATE = {
  invite: 'Indicar um filme',
  /** The invitation asks; the page's one lead explains (#1298). */
  inviteLead: 'Tem um filme que você quer ver hoje?',
  /** Once hers is in (#1298): what another one does. */
  invitedLead: (title: string) =>
    `Você indicou ${title}. Outra indicação entra no lugar dela.`,
  inviteAgain: 'Trocar a indicação',
  title: 'Indicar um filme',
  /** The one lead of the Indicação, on the link's page and the Cartaz's
   * sheet (#1298), in one line (#1458): a film that would not enter says
   * why on its row, and the invitation says that a new one replaces hers. */
  lead: 'O filme entra na lista com o seu nome.',
  /** In her words, not the app's (#1357). */
  label: 'Título do filme',
  submit: 'Buscar',
  nominate: 'Indicar',
  /** The Indicar's words, and "Não entra" on a film the check refused
   * (#1425). */
  buttonLabel: (wontEnter: boolean) => (wontEnter ? 'Não entra' : 'Indicar'),
  /** The Indicar's name for the reader. */
  buttonName: (title: string, wontEnter: boolean) =>
    wontEnter ? `${title} não entra` : `Indicar ${title}`,
  none: 'Nenhum filme do Catálogo com esse título.',
  short: 'Digite pelo menos 2 letras.',
  unavailable: 'Não deu para buscar agora. Tente de novo daqui a pouco.',
  /** The engine's refusal, the same on every screen (#1077): "Não deu
   * para indicar Cais 3: Veto de Iara a terror." */
  refused: (reason: string) => `Não deu para indicar ${reason}.`,
  /** The film she nominated, in a search: its button, off (#1298, #1357). */
  yours: 'Indicado por você',
  failed: 'Não deu para indicar agora. Tente de novo daqui a pouco.',
  back: 'Voltar para a lista',
  year: (year: number | null) => (year === null ? '' : ` (${year})`),
  /** The film's line: "indicado por Iara", "indicado por você" (#935);
   * with the Climas the film is not, the Cartaz's "indicado por Iara, mas
   * não é leve" (#937). */
  by: (names: readonly string[], notMoods?: string) =>
    `indicado por ${andNames(names)}${notMoods ? `, mas não é ${notMoods}` : ''}`,
  /** After her Indicação went in (#935). */
  done: (title: string) => `Pronto: ${title} está na lista, indicado por você.`,
  searching: 'Buscando…',
  sending: 'Indicando…',
  close: 'Fechar',
}

// Quem já viu?'s words (#543): the grid of the films most likely to reach
// the Session's list, for a Presente with few Notas, on the Link da Sessão
// (she marks her own; the Cartaz has none since #1509). A Session of Séries de TV says séries (#934, as #804).

const WORDS = {
  film: {
    one: 'filme',
    many: 'filmes',
    the: 'os',
    them: 'Eles saem',
    Many: 'Filmes',
    showOne: 'Mostrar o filme',
  },
  show: {
    one: 'série',
    many: 'séries',
    the: 'as',
    them: 'Elas saem',
    Many: 'Séries',
    showOne: 'Mostrar a série',
  },
} as const

/** The Dono who looks, in place of her name (#1096). */
export const VOCE = 'Você'

export const SEEN_CHECK = {
  title: 'Quem já viu?',
  /** Who marks: one Presente is "você" (`VOCE`, her own grid or the Dono
   * alone) or her name, never "cada um" (#1354); several are "cada um". */
  lead: (names: readonly string[], kind: TitleKind = 'film') => {
    const w = WORDS[kind]
    const tap = `Toque ${kind === 'show' ? 'nas' : 'nos'} ${w.many}`
    const [one] = names
    return names.length === 1 && one !== undefined
      ? `${tap} que ${one === VOCE ? 'você' : one} já viu e dê a nota. ${w.them} da lista desta Sessão.`
      : `Quem tem poucas notas: ${tap.toLowerCase()} que cada um já viu e dê a nota. ${w.them} da lista, e o resto fica no lugar.`
  },
  /** Her grid as a row of the link's "Se quiser" (#1413). */
  markOwn: (count: number, kind: TitleKind = 'film') =>
    `Marcar o que já vi (${count === 1 ? `1 ${WORDS[kind].one}` : `${count} ${WORDS[kind].many}`})`,
  showOwn: (count: number, kind: TitleKind = 'film') =>
    count === 1
      ? WORDS[kind].showOne
      : `Mostrar ${WORDS[kind].the} ${count} ${WORDS[kind].many}`,
  /** The link's open line flips to fold it again (#1291). */
  hideOwn: (count: number, kind: TitleKind = 'film') =>
    count === 1
      ? `Esconder ${kind === 'show' ? 'a série' : 'o filme'}`
      : `Esconder ${WORDS[kind].the} ${WORDS[kind].many}`,
  legend: (name: string, kind: TitleKind = 'film') =>
    `${WORDS[kind].Many} que ${name === VOCE ? 'você' : name} já viu`,
  film: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  rating: (title: string) => `Nota para ${title}`,
  /** Under a marked tile, the way to its Nota under the grid (#1291). */
  tileRating: (rating: string | undefined) =>
    rating === undefined || rating === ''
      ? 'Dar nota'
      : `Nota ${rating} · mudar`,
  /** Over the marked films' Notas, under the grid (#1226): a film goes
   * with its Nota only (#1542). */
  ratingsLead: 'Dê a nota de cada um que marcou: sem nota, o filme não vai.',
  marked: (n: number) =>
    n === 0 ? 'Nenhum marcado' : n === 1 ? '1 marcado' : `${n} marcados`,
  /** A saga's one cover in the grid (#1491): "Saga Trilogia do Cais: 4
   * filmes", all its films, not only the grid's. */
  saga: (label: string, count: number) =>
    `Saga ${label}: ${count === 1 ? '1 filme' : `${count} filmes`}`,
  /** Under a marked saga cover, the way to its list under the grid. */
  sagaTile: (checked: number, of: number) => `${checked} de ${of} · mudar`,
  /** Over a marked saga's list: all checked, she unchecks what she missed. */
  sagaLead: (label: string) => `${label}: desmarque o que não viu.`,
  /** A saga's film she already has a Já visto of: checked, not posted. */
  sagaSeen: 'já visto',
  send: 'Pronto',
  sending: 'Salvando…',
  failed: 'Não deu para salvar. Confira as notas e tente de novo.',
  /** After Pronto: what left the list (#1226), when the post said how
   * many of her marked films were on it ("2 filmes saíram: você já viu.",
   * #1354, #1425). */
  done: (left?: number) =>
    left === undefined
      ? 'Já vistos salvos. A lista foi refeita sem eles.'
      : left === 0
        ? 'Já vistos salvos. Nenhum deles estava na lista desta Sessão, que fica como estava.'
        : `${left === 1 ? '1 filme saiu' : `${left} filmes saíram`}: você já viu.`,
} as const

type Tile =
  | { kind: 'film'; film: SeenCheckFilm }
  | { kind: 'saga'; saga: SeenCheckSaga; cover: SeenCheckFilm }

/** The grid's tiles in order: a film, or the saga cover in the place of
 * its first film there; its other films go under the cover. */
export function gridTiles(
  films: ReadonlyArray<SeenCheckFilm>,
  sagas: ReadonlyArray<SeenCheckSaga>,
): Tile[] {
  const sagaOf = new Map(
    sagas.flatMap((saga) => saga.listed.map((id) => [id, saga] as const)),
  )
  const shown = new Set<string>()
  return films.flatMap((film): Tile[] => {
    const saga = sagaOf.get(film.id)
    if (saga === undefined) return [{ kind: 'film', film }]
    if (shown.has(saga.id)) return []
    shown.add(saga.id)
    return [{ kind: 'saga', saga, cover: film }]
  })
}

// The Galeria's rating mode's words (#569).

const notes = (n: number) => (n === 1 ? '1 nota' : `${n} notas`)

/** "seu" when the Dono rates for herself; for another Pessoa, a neutral
 * "no gosto" (#941), as people say it (#1364). */
const tasteOf = (self: boolean) => (self ? 'no seu gosto' : 'no gosto')

export const GALLERY_RATING = {
  title: 'Dar notas',
  /** The shelf that opens the Sagas picker (#1508). */
  sagas: 'Sagas',
  /** The grid's lead, whatever the filters and the order (#1558). */
  lead: 'Escolha uma capa e dê a nota.',
  /** The Sagas shelf's lead (#1558). */
  sagasLead: 'Escolha uma saga e marque o que você viu.',
  /** Only where there is a keyboard, and not at a phone's width (#922, #968). */
  keys: 'No teclado, as teclas 1 a 9 dão a nota, e o 0 dá 10.',
  /** Whose taste, for another Pessoa; her own page is just "Dar notas"
   * (#1558): "Avaliando o seu gosto" read as a judgment of her taste. */
  as: (name: string, self: boolean) => (self ? null : `Avaliando como ${name}`),
  /** The count and the goal as every screen says them (#923): the written
   * Notas, and apart the ones that wait for Pronto (#968). */
  progress: (rated: number, needed: number, self: boolean, waiting = 0) =>
    (rated >= needed
      ? `${notes(rated)}: já dá para acertar ${tasteOf(self)}`
      : `Mais ${notes(needed - rated)} e a gente começa a acertar`) +
    (waiting > 0 ? `. ${notes(waiting)} esperando o Pronto` : ''),
  strip: (title: string) => `Nota de ${title}`,
  /** Before the film's title in the strip's heading, for the screen
   * reader: the dialog's name is the heading, "Nota de <título>" (#1600). */
  stripLead: 'Nota de',
  ratingOf: (n: number) => `Nota ${n}`,
  /** A cover's own form, without the script, when the Dono rates for
   * another Pessoa (#1280). */
  plain: { choose: 'Escolha', save: 'Gravar' },
  notSeen: 'Não vi',
  close: 'Fechar',
  /** The mark on a poster with something in the draft, as the Galeria
   * writes a Já vi (#1035). */
  marked: (value: number | 'seen') =>
    value === 'seen' ? 'Já vi' : `Já vi · ${ratingText(value)}`,
  /** What waits for Pronto: not written yet (#968). */
  pending: (ratings: number, seen: number, saga = 0) => {
    const draft =
      seen === 0
        ? ratings === 0
          ? null
          : `${notes(ratings)} a gravar`
        : `${notes(ratings)} · ${seen} ${seen === 1 ? 'vista' : 'vistas'} sem nota, a gravar`
    // The opened saga's films wait for its own Gravar (#1513).
    const sagaText =
      saga === 0
        ? null
        : `${saga === 1 ? '1 filme' : `${saga} filmes`} da saga a gravar`
    if (draft === null) return sagaText ?? 'Nenhuma nota a gravar'
    return sagaText === null ? draft : `${draft} · ${sagaText}`
  },
  done: 'Pronto',
  /** What Pronto saved, counted as the bar counts it (#1420): the Notas,
   * and apart the films seen without one. */
  written: (ratings: number, seen = 0) => {
    const saved =
      ratings === 0
        ? ''
        : `${notes(ratings)} ${ratings === 1 ? 'salva' : 'salvas'}`
    const seenText = `${seen === 1 ? '1 filme visto' : `${seen} filmes vistos`} sem nota`
    if (seen === 0) return `${saved}.`
    if (ratings === 0) return `${seenText} ${seen === 1 ? 'salvo' : 'salvos'}.`
    return `${saved} e ${seenText}.`
  },
  leave:
    'As notas ainda não foram salvas. Só o Pronto salva. Sair mesmo assim?',
  refusals: {
    pedido: 'Não deu para salvar. As notas chegaram incompletas.',
    alvo: 'Um dos filmes não está no Catálogo. Nada foi salvo.',
    dono: 'Esta Pessoa é Dono e avalia os filmes pela própria conta.',
    pessoa: 'Essa Pessoa não existe mais.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar. O erro ficou registrado.',
  },
  unavailable: 'Não deu para abrir os filmes agora.',
  unavailableHint: 'Tente de novo daqui a pouco.',
  empty: 'Nenhum filme a avaliar com esses filtros.',
  /** A Pessoa with no birth year (#1222): open above the grid (#1278),
   * and "Não é criança" shuts it for an adult guest. */
  ageAsk: {
    summary: (name: string) => `${name} é criança?`,
    lead: (name: string) =>
      `Diga o ano em que ${name} nasceu, e os filmes daqui começam pelos da idade dela. Toda Sessão com ${name} também.`,
    notChild: (name: string) => `${name} não é criança`,
  },
} as const

// The Galeria's words (#556).

const thousands = (n: number) => n.toLocaleString('pt-BR')

const andList = (items: readonly string[]) =>
  items.length <= 1
    ? items.join('')
    : `${items.slice(0, -1).join(', ')} e ${items.at(-1)}`

const LOOKED_IN = {
  votos: 'mais votados',
  prevista: 'de maior Nota prevista',
  nota: 'de nota mais alta',
  ano: 'mais novos',
  antigos: 'mais antigos',
  curtos: 'mais curtos',
  longos: 'mais longos',
  titulo: 'primeiros de A a Z',
} as const

/** An offer in a chip's few words (#1177). */
const OFFER_WORDS = {
  assinatura: 'assinatura',
  gratis: 'grátis',
  aluguel: 'aluguel',
  compra: 'compra',
} as const

export const GALLERY = {
  title: 'Galeria',
  lead: 'O Catálogo inteiro. Cada capa abre o filme.',
  /** Under Séries (#1043). */
  leadShows: 'O Catálogo inteiro. Cada capa abre a série.',
  count: thousands,
  /** The count while a change of filters is on its way (#1040). */
  counting: 'Contando os filmes…',
  films: 'Filmes',
  /** The Séries de TV (#531): the switch, the count and the grid. */
  kinds: 'Filmes ou séries',
  shows: 'Séries',
  moreShows: 'Mais séries',
  showsEmpty: 'Nenhuma série com esses filtros',
  showsEmptyHint: 'Tire um filtro, ou todos para ver as séries do Catálogo.',
  filters: 'Filtros',
  /** Explorar's sheet of what the quick chips do not hold (#1478). */
  moreFilters: 'Mais filtros',
  apply: 'Aplicar filtros',
  clear: 'Tirar os filtros',
  /** A filter off, the same word as in Pedir filme (#1556). */
  any: 'Qualquer',
  genre: 'Gênero',
  mood: 'Clima',
  decade: 'Década',
  decadeOf: LIST_FILTERS.decadeOf,
  country: 'País',
  language: 'Idioma original',
  rating: 'Nota mínima no IMDb',
  /** The quick bar's chip (#1478). */
  quickRating: 'Nota mínima',
  ratingOf: (n: number) => `${n.toLocaleString('pt-BR')} ou mais`,
  votes: 'Votos no IMDb',
  votesOf: (n: number) =>
    n >= 1000
      ? `${thousands(n / 1000)} mil ou mais`
      : `${thousands(n)} ou mais`,
  /** The editorial shelves (#658): a row of links, and their filters. */
  shelves: 'Destaques',
  curatedList: 'Lista curada',
  award: 'Prêmio',
  nominees: (award: string) => `${award} (indicados)`,
  topRated: (n: number) => `Os ${thousands(n)} de maior nota`,
  /** "Classificação até" (#1102): the ClassInd badge, the films with no
   * rating out. */
  ageRating: 'Classificação até',
  ageRatingHint: 'Filme sem classificação fica de fora.',
  ageRatingOf: (rating: string | number) =>
    rating === 'L' ? 'Livre' : `${rating} anos`,
  /** The chips of the filters that are not a list (#1102). */
  chips: {
    nota: (n: number) => `Nota ${n.toLocaleString('pt-BR')}+`,
    votos: (n: number) =>
      n >= 1000
        ? `${thousands(n / 1000)} mil+ votos`
        : `${thousands(n)}+ votos`,
    classificacao: (rating: string | number) =>
      rating === 'L' ? 'Livre' : `Até ${rating} anos`,
    /** The offers that count, when not the default (#1177). */
    oferta: (offers: readonly (keyof typeof OFFER_WORDS)[]) =>
      `Conta: ${andList(offers.map((offer) => OFFER_WORDS[offer]))}`,
    /** Away from the sheet's "Lançamento" (#1235), the chip names it. */
    ano: { este: 'Lançados este ano', passado: 'Lançados no ano passado' },
  },
  seen: 'Já vi?',
  seenAny: 'Tanto faz',
  /** Gênero's and Década's quick menus, first: the group off (#1556). */
  listAny: 'Tanto faz',
  seenYes: 'Já vi',
  seenNo: 'Não vi',
  watchlist: 'Na minha lista',
  filmList: 'Lista de filmes',
  /** The streaming services (#559): only the films one offers in Brazil
   * by subscription, free or with ads. */
  services: 'Onde assistir',
  /** The sheet's line under the services (#1177): why the button says
   * "até", in the visitor's words, not the sheet's own labels (#1239). */
  servicesHint:
    'Cada filme é conferido no serviço depois que você aplica, então a conta é um máximo. Dados: JustWatch.',
  justWatch: 'dados: JustWatch',
  /** The row of logos over the grid (#1177): a tap turns the service's
   * filter on, another takes it out. */
  serviceRow: 'Onde assistir',
  serviceOn: (name: string) => `${name}, filtro ligado`,
  /** With a service on, the offers that count (#1177). */
  offers: 'O que conta no serviço',
  offersHint: 'Sem escolher, contam assinatura e grátis.',
  offerNames: {
    assinatura: 'Assinatura',
    gratis: 'Grátis ou com anúncios',
    aluguel: 'Aluguel',
    compra: 'Compra',
  },
  /** "Este ano" and "Ano passado" (#1177), from the engine's Today. */
  year: 'Lançamento',
  yearAny: 'Qualquer ano',
  /** Under it (#1556): what it says that a decade's chip cannot. */
  yearHint:
    'Este ano e o passado andam com a data. Para uma época, use a Década.',
  years: { este: 'Este ano', passado: 'Ano passado' },
  /** Under a service, in place of the count: how far the pages looked, in
   * the order of the page. */
  looked: (n: number, sort: keyof typeof LOOKED_IN) =>
    `Procurei nos ${thousands(n)} ${LOOKED_IN[sort]} com esses filtros`,
  lookMore: 'Procurar mais',
  emptySoFar: 'Nenhum filme nesses serviços até aqui',
  emptySoFarHint: 'Procure mais adiante, ou tire um serviço.',
  sort: 'Ordem',
  /** The button in the filter row (#1543): the order on, which opens the
   * choice. */
  sortBy: (order: string) => `Ordenar: ${order}`,
  ratingOrder: 'Da maior para a menor nota do IMDb.',
  /** #1702: the order is the safe score, the prediction less its doubt;
   * #1703: over every film she has not rated, the ones with none last. */
  predictedRated:
    'Ordem pela nota segura: a prevista, descontada a dúvida. Sem os que já têm Nota; os sem Nota prevista vêm no fim.',
  /** #1703: until her first stored set is there, the page is Mais votados. */
  predictedComputing:
    'Calculando suas Notas previstas. Enquanto isso, os mais votados.',
  /** The default vote floor for sorting by the IMDb rating (#1700). */
  ratingFloor: (votes: number) =>
    `Da maior para a menor nota do IMDb, só filmes com ${votes >= 1000 && votes % 1000 === 0 ? `${votes / 1000} mil` : thousands(votes)} votos ou mais`,
  /** Explorar's search box (#1478). */
  search: 'Buscar no Catálogo',
  searchPlaceholder: 'Buscar um título',
  clearSearch: 'Limpar a busca',
  /** With the search and filters on, nothing left: the search alone. */
  searchWithoutFilters: 'Buscar sem os filtros',
  searchEmpty: (q: string) => `Nada com “${q}” e esses filtros`,
  searchEmptyHint: 'A busca soma com os filtros ligados.',
  /** The people the search finds, over the covers (#1478). */
  people: 'Pessoas',
  /** The mode switch (#1803): Explorar and its rating mode. */
  modes: {
    label: 'Explorar ou dar notas',
    explore: 'Explorar',
    rate: 'Dar notas',
  },
  sorts: {
    votos: 'Mais votados',
    prevista: 'Nota prevista',
    nota: 'Nota do IMDb',
    ano: 'Mais novos',
    antigos: 'Mais antigos',
    curtos: 'Mais curtos',
    longos: 'Mais longos',
    titulo: 'Título (A–Z)',
  },
  imdb: (rating: string) => `${rating} IMDb`,
  poster: (title: string, year: number | null) =>
    year === null ? title : `${title} (${year})`,
  more: 'Mais filmes',
  /** While the next page comes (#894). */
  loadingMore: 'Carregando mais filmes…',
  /** The next page did not come. */
  moreFailed: 'Não deu para trazer mais filmes.',
  retry: 'Tentar de novo',
  /** The JÁ VI stamp on a poster (#562), with her Nota. */
  stamp: (mark: number | 'seen') =>
    mark === 'seen' ? 'Já vi' : `Já vi · ${ratingText(mark)}`,
  /** The poster's button that opens the 1–10 strip. */
  seenButton: (title: string, mark: number | 'seen' | null) =>
    mark === null
      ? `Já vi ${title}`
      : `Já vi ${title}: ${mark === 'seen' ? 'sem nota' : `nota ${ratingText(mark)}`}`,
  undo: 'Desfazer',
  actions: 'Mais ações',
  openFilm: 'Abrir a página do filme',
  /** The "…" menu's toggle (#566), and the mark it leaves on the poster. */
  wantToWatch: 'Quero ver',
  onMyList: 'Na minha lista',
  /** A film only an imported list has: removed at its service. */
  onImported: (service: string) => `Na sua lista do ${service}`,
  removeAt: (service: string) => `Para tirar, tire no ${service}.`,
  listRefusals: {
    pedido: 'Não deu para salvar: o pedido chegou incompleto.',
    alvo: 'Este filme não está no Catálogo. Nada foi salvo.',
    importado:
      'Este filme está numa lista importada. Tire-o no serviço de onde ela veio.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar. O erro ficou registrado.',
  },
  seenRefusals: {
    pedido: 'Não deu para salvar: a nota chegou incompleta.',
    alvo: 'Este filme não está no Catálogo. Nada foi salvo.',
    indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para salvar. O erro ficou registrado.',
  },
  /** The menu's Indicação (#567): one row per open Session, or a new one
   * like the film. */
  nominate: 'Indicar para a Sessão',
  nominateTo: (day: string, others: readonly string[]) =>
    others.length === 0
      ? `Sessão de ${day}`
      : `Sessão de ${day} com ${andList(others)}`,
  newSessionLike: 'Nova Sessão com este',
  nominated: {
    entrou: (title: string) => `${title} entrou na Sessão.`,
    'na-lista': (title: string) =>
      `${title} já estava na Sessão. Agora diz que você indicou.`,
  },
  nominateRefused: NOMINATE.refused,
  nominateFailures: {
    pedido: 'Não deu para indicar: o pedido chegou incompleto.',
    sessao: 'Esta Sessão não está mais aberta para você indicar.',
    indisponivel: 'Não deu para indicar agora. Tente de novo daqui a pouco.',
    falha: 'Não deu para indicar. O erro ficou registrado.',
  },
  empty: 'Nenhum filme com esses filtros',
  emptyHint: 'Tire um filtro, ou todos para ver o Catálogo inteiro.',
  unavailable: 'Não deu para abrir a Galeria agora.',
  unavailableHint: 'Tente de novo daqui a pouco.',
} as const

// The Galeria's Indicação (#567): the post of a poster's menu, and the reply to the last one in words.

async function galleryAnswer<T>(
  pending: Promise<{ value: T } | { value?: undefined } | { status: number }>,
): Promise<NonNullable<T> | { error: 'indisponivel' }> {
  const result = await pending.catch(() => null)
  return (
    (result && 'value' in result ? result.value : null) ?? {
      error: 'indisponivel',
    }
  )
}

/** Posts the menu's form; the answer, or `indisponivel` with none. */
export type SendNominate = (form: FormData) => Promise<NominateAnswer>

/** The app's: the form to `GALLERY_NOMINATE`, JSON back. */
export const postNominate: SendNominate = (form) =>
  galleryAnswer(nominateFromGallerySubmit(GALLERY_NOMINATE, form))

/** The reply to a nomination of `title`, in words: the Galeria's and the
 * Cartaz's sheet (#935). */
export function nominationReply(title: string, answer: NominateAnswer): string {
  if ('nominated' in answer) return GALLERY.nominated[answer.nominated](title)
  if ('refused' in answer) return GALLERY.nominateRefused(answer.refused)
  return GALLERY.nominateFailures[answer.error]
}

/** The last nomination's reply, and the call that makes one. */
export function useNominations(send: SendNominate | undefined) {
  const [reply, setReply] = useState<string | null>(null)
  return {
    reply,
    nominate: async (film: GalleryFilm, session: string) => {
      if (!send) return
      const form = new FormData()
      form.append('sessao', session)
      form.append('filme', film.id)
      setReply(nominationReply(film.title, await send(form)))
    },
  }
}

export type Nominations = ReturnType<typeof useNominations>

// The Galeria's one-tap Já vi (#562): which poster's strip is open, what each poster says now (the view's stamp, or
// what she just said), the Fatos "Desfazer" takes back, and why the last post wrote nothing. What she said holds for
// the poster it was said over: a newer one (the sheet stamped it, #1695, or the Galeria was read again) says its own.

/** Posts the strip's form; the answer, or `indisponivel` with none. */
export type SendSeen = (form: FormData) => Promise<SeenAnswer>

/** The app's: the form to `GALLERY_SEEN`, JSON back. */
export const postSeen: SendSeen = (form) =>
  galleryAnswer(markSeenSubmit(GALLERY_SEEN, form))

type Mark = number | 'seen' | null

/** What a poster says after a post: its stamp, what Desfazer takes, and
 * the poster it was said over. */
type Said = {
  readonly mark: Mark
  readonly undo: readonly UndoToken[]
  readonly over: GalleryFilm
}

const formOf = (fields: ReadonlyArray<readonly [string, string]>) => {
  const form = new FormData()
  for (const [name, value] of fields) form.append(name, value)
  return form
}

const saidField = (said: SeenSaid) =>
  said === 'seen' ? 'sem' : said === 'rewatch' ? 'reveria' : String(said)

export function useSeenMarks(send: SendSeen | undefined) {
  const [said, setSaid] = useState<Readonly<Record<string, Said>>>({})
  const [open, setOpen] = useState<GalleryFilm | null>(null)
  const [refused, setRefused] = useState<SeenRefusal | null>(null)
  const post = async (film: GalleryFilm, fields: Array<[string, string]>) => {
    if (!send) return
    const answer = await send(formOf(fields))
    if ('error' in answer) return setRefused(answer.error)
    setRefused(null)
    setSaid((now) => ({ ...now, [film.id]: { ...answer, over: film } }))
  }
  const saidOf = (film: GalleryFilm) => {
    const entry = said[film.id]
    return entry?.over === film ? entry : undefined
  }
  const markOf = (film: GalleryFilm): Mark => saidOf(film)?.mark ?? film.seen
  return {
    open,
    refused,
    setOpen,
    markOf,
    undoOf: (film: GalleryFilm) => saidOf(film)?.undo ?? [],
    say: (film: GalleryFilm, value: SeenSaid) => {
      setOpen(null)
      return post(film, [
        ['filme', film.id],
        ['nota', saidField(value)],
      ])
    },
    undo: (film: GalleryFilm) =>
      post(
        film,
        (saidOf(film)?.undo ?? []).map((token) => ['desfazer', token]),
      ),
  }
}

export type SeenMarks = ReturnType<typeof useSeenMarks>

// The Galeria's "Quero ver" (#566): the list each poster is on now (the view's, or what the last toggle answered),
// and why the last toggle wrote nothing. The toggle's answer holds for the poster it was over: a newer one (the sheet
// stamped it, #1695, or the Galeria was read again) says its own.

/** Posts the toggle's form; the answer, or `indisponivel` with none. */
export type SendWatchlist = (form: FormData) => Promise<WatchlistAnswer>

/** The app's: the form to `GALLERY_WATCHLIST`, JSON back. */
export const postWatchlist: SendWatchlist = (form) =>
  galleryAnswer(toggleWatchlistSubmit(GALLERY_WATCHLIST, form))

export function useWatchlistMarks(send: SendWatchlist | undefined) {
  const [lists, setLists] = useState<
    Readonly<
      Record<
        string,
        { readonly list: string | null; readonly over: GalleryFilm }
      >
    >
  >({})
  const [refused, setRefused] = useState<WatchlistRefusal | null>(null)
  const listOf = (film: GalleryFilm): string | null => {
    const toggled = lists[film.id]
    return toggled?.over === film ? toggled.list : film.watchlist
  }
  return {
    refused,
    listOf,
    toggle: async (film: GalleryFilm) => {
      if (!send) return
      const form = new FormData()
      form.append('filme', film.id)
      form.append('lista', listOf(film) === 'filmes' ? 'nao' : 'sim')
      const answer = await send(form)
      if ('error' in answer) return setRefused(answer.error)
      setRefused(null)
      setLists((now) => ({
        ...now,
        [film.id]: { list: answer.watchlist, over: film },
      }))
    },
  }
}

export type WatchlistMarks = ReturnType<typeof useWatchlistMarks>

// The Galeria's pages as TanStack Query holds them (#894): one infinite query per address, which the route's loader
// fills and the screen grows as the grid scrolls. Client-safe.

/** How often a Galeria whose Notas previstas are being computed (#1703)
 * reads again: from the first page, so the pages it shows next are the
 * ranked ones. */
const COMPUTING_REFETCH_MS = 5000

/** The Galeria of `search`, a page at a time. */
export const galleryQuery = (search: GallerySearch) => ({
  ...cursorListQuery(
    ['galeria', search],
    (cursor) => readGallery({ data: { search, cursor } }),
    (page: GalleryPage) => page.next,
  ),
  refetchInterval: (query: {
    state: { data?: { pages: ReadonlyArray<GalleryPage | null> } }
  }) =>
    query.state.data?.pages[0]?.computing === true
      ? COMPUTING_REFETCH_MS
      : false,
})

type GalleryPages = InfiniteData<GalleryPage | null, string | undefined>

/** A query of `galleryQuery`: `['galeria', search]`, the search an object
 * (the rating mode's and the Indicar's keys go on with a word). */
const isGallery = (query: Query) =>
  query.queryKey.length === 2 &&
  typeof query.queryKey[1] === 'object' &&
  query.queryKey[1] !== null

/** Whether a Galeria the client holds has film `id` on a page. */
const holds = (client: QueryClient, id: string) =>
  client
    .getQueriesData<GalleryPages>({
      queryKey: ['galeria'],
      predicate: isGallery,
    })
    .some(([, data]) =>
      data?.pages.some((page) => page?.films.some((film) => film.id === id)),
    )

/** The pages with film `id`'s poster saying `mark`; the rest as it was. */
function stamped(data: GalleryPages, id: string, mark: PosterMark) {
  return {
    ...data,
    pages: data.pages.map((page) =>
      page?.films.some((film) => film.id === id)
        ? {
            ...page,
            films: page.films.map((film) =>
              film.id === id ? { ...film, ...mark } : film,
            ),
          }
        : page,
    ),
  }
}

/** After an action on film `id` in its sheet or on its page (#1695): every
 * Galeria the client holds with the film says what its poster says now,
 * read for that film alone. No page is read again, so the grid keeps its
 * place, and a film that left the filters ("Não vi", and she saw it)
 * stays on it until the next read. Nothing is read when no Galeria holds
 * the film. */
export async function stampPoster(client: QueryClient, id: string) {
  if (!holds(client, id)) return
  const mark = await readPosterMark({ data: id }).catch(() => null)
  if (mark === null) return
  client.setQueriesData<GalleryPages>(
    { queryKey: ['galeria'], predicate: isGallery },
    (data) => (data === undefined ? data : stamped(data, id, mark)),
  )
}

/** The open Sessions she may nominate a film to (#506). Explorar seeds
 * this query on entry and the menu can refresh it independently. */
export const nominationSessionsQuery = () =>
  queryOptions({
    queryKey: ['galeria', 'indicar'],
    queryFn: () => readNominationSessions(),
    staleTime: 60_000,
  })

/** The rating mode of `search` (#569), a page at a time: each page says
 * whose taste again, and holds a page of the Galeria. */
export const ratingModeQuery = (search: RatingModeSearch) =>
  cursorListQuery(
    ['galeria', 'avaliar', search],
    (cursor) => readRatingMode({ data: { search, cursor } }),
    (view: RatingModeView) =>
      view.kind === 'page' ? (view.gallery?.next ?? null) : null,
  )

/** The Galeria the pages hold, or null when the first could not be read:
 * the films in order, how far the streaming filter looked (the last
 * page's) and the pages' warnings, each once. */
export function galleryViewOf(
  pages: ReadonlyArray<GalleryPage | null>,
): GalleryView | null {
  const first = pages[0]
  if (first?.options === undefined) return null
  const read = pages.filter((page) => page !== null)
  const last = read.at(-1)
  const warnings = [...new Set(read.flatMap((page) => page.warnings ?? []))]
  return {
    films: read.flatMap((page) => page.films),
    total: first.total,
    more: last?.next != null,
    ...(last?.streaming !== undefined && { streaming: last.streaming }),
    ...(warnings.length > 0 && { warnings }),
    options: first.options,
    ...(first.people !== undefined && { people: first.people }),
    ...(first.computing === true && { computing: true }),
  }
}

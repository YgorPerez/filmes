import { SAVE_REFUSALS, listed } from '@filmes/finder/words'
import { saveEdit } from '#/content/edits'
import { CARD_MENU, importedFrom } from '@filmes/finder/card-menu-words'
import { filmActionPath, UNSEE_UNDO_MS } from '#/content/person-action'
import { filmSearch } from '#/content/film-search'
import { newList } from '@filmes/finder/edits'
import { NEW_LIST } from '@filmes/finder/list-card'
import { starsLabel } from '@filmes/finder/stars'
import type { CardSends, MarkedFilm } from './card-marks'
import { FILM_REFUSALS } from './film-refusals'
import {
  LIST_FILTERS,
  galleryOffered,
  galleryTitle,
  isOrigin,
  offered,
} from '@filmes/finder/filter-options'
import { asOn, matching, optionOf } from '@filmes/finder/option-names'
export { LIST_FILTERS } from '@filmes/finder/filter-options'
import type { Filters } from '@filmes/finder/discovery'
import type { Facet } from '@filmes/finder/facet-page'
import { EXPLORE_WORDS } from '@filmes/finder/explore-words'
import { KIND_WORDS, kindSlot, singleKind } from '@filmes/finder/kind-choices'
import {
  nominateFromGallerySubmit,
  filmActionSubmit,
  readGallery,
  readNominationSessions,
  readRatingMode,
  readFilterItems,
  readTagsFound,
  searchTagsFor,
} from '#/content/gallery'
import { readFacetPage } from '#/content/film-page'
import { useState } from 'react'
import {
  GALLERY_NOMINATE,
  type NominateAnswer,
  type SeenSaid,
  type RatingModeSearch,
  gallerySearch,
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
  RatingModeView,
} from '#/platform/people'
import { queryOptions } from '@tanstack/react-query'
import { cursorListQuery } from './social-queries'
import type { TitleKind } from './billboard-lines'
import type {
  SeenCheckFilm,
  SeenCheckSaga,
  FilterItemField,
} from '@filmes/engine'
import type { FilterGroup, FilterOption } from './ds/filter-sheet'
import { searchFor } from '#/content/catalog-search'
import { GALLERY_PARAMS } from '@filmes/finder/filter-fields'

/** The names she learned since the page came: values a search found. */
export type Learned = Readonly<Record<string, Readonly<Record<string, string>>>>

/** A search the server refused finds nothing, unless it could not look at
 * all: the field then says so, not that there is none (#3370). */
function nothing(answer: { refused: string } | null): FilterOption[] {
  if (answer?.refused === 'indisponivel') throw new Error(answer.refused)
  return []
}

const findTags = async (text: string): Promise<FilterOption[]> => {
  const answer = await searchTagsFor(text)
  return 'found' in answer
    ? answer.found.map((tag) => ({
        value: tag.name,
        label: tag.label ?? tag.name,
      }))
    : nothing(answer)
}

const findPeople = async (text: string): Promise<FilterOption[]> => {
  const answer = await searchFor(text, 'people')
  return answer && 'found' in answer
    ? answer.found.people.map((p) => ({ value: p.id, label: p.label }))
    : nothing(answer)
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

/** What Filtros finds of a filter too large to list, by its field. */
export async function findOptions(
  key: string,
  text: string,
  filters: Filters = {},
  rating?: string,
  within?: Facet,
) {
  if (key === GALLERY_PARAMS.tags.include)
    return readTagsFound({
      data: {
        search: gallerySearch(filters),
        query: text,
        ...(rating && { pessoa: rating }),
        ...(within && { within }),
      },
    })
  const group = LIST_GROUPS.find((each) => GALLERY_PARAMS[each].include === key)
  return (group && ITEM_SEARCHES[group]?.find(text)) ?? []
}

/** A value's name when the group does not list it: one she found, an
 * award's nominees (an old link's `-indicado`), or the value itself. */
function nameOf(
  group: string,
  value: string,
  listed: readonly FilterOption[],
  learned: Learned,
): string {
  const found = optionOf(listed, value)?.label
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
  /** Explorar's own: this year and the last among the decades (#3175). */
  explore = false,
): FilterGroup[] {
  const lists = explore ? galleryOffered(options) : offered(options)
  return only.map((group) => {
    const listed: FilterOption[] = asOn(
      lists[group],
      Object.keys(state[group] ?? {}),
    )
    const missing = Object.keys(state[group] ?? {})
      .filter((value) => !listed.some((o) => o.value === value))
      .map((value) => ({
        value,
        label: nameOf(group, value, listed, learned),
      }))
    return {
      id: group,
      title: explore ? galleryTitle(group) : LIST_FILTERS.groups[group],
      options: [...missing, ...listed],
      ...(group === 'services' && {
        hint: LIST_FILTERS.servicesHint,
      }),
      ...(group === 'tags' && {
        search: { label: LIST_FILTERS.findTag, find: findTags },
      }),
      ...(ITEM_SEARCHES[group] && { search: ITEM_SEARCHES[group] }),
      ...(isOrigin(group) && {
        letters: true,
        // The page has them all: a variant's name finds its language.
        search: {
          label:
            group === 'countries'
              ? LIST_FILTERS.findCountry
              : LIST_FILTERS.findLanguage,
          find: async (text: string) => matching(listed, text),
        },
      }),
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
  (groups: readonly FilterGroup[]) => (group: string, value: string) => {
    const option = groups
      .find((g) => g.id === group)
      ?.options.find((o) => o.value === value)
    return option?.chip ?? option?.label ?? value
  }

// The words of the Indicação (#506): the Link da Sessão's page where a Presente puts a film forward, its invitation,
// the Cartaz's sheet (#935) and the line on the film.

/** "Iara", "Iara e você", "Iara, Teo e você". */
const andNames = (names: readonly string[]) =>
  names.length <= 1
    ? names.join('')
    : `${names.slice(0, -1).join(', ')} e ${names.at(-1)}`

export const NOMINATE = {
  invite: 'Indicar um título',
  /** The invitation asks; the page's one lead explains (#1298). */
  inviteLead: 'Tem algo que você quer ver hoje?',
  /** Once hers is in (#1298): what another one does. */
  invitedLead: (title: string) =>
    `Você indicou ${title}. Outra indicação entra no lugar dela.`,
  inviteAgain: 'Trocar a indicação',
  title: 'Indicar um título',
  /** The one lead of the Indicação, on the link's page and the Cartaz's
   * sheet (#1298), in one line (#1458): a film that would not enter says
   * why on its row, and the invitation says that a new one replaces hers. */
  lead: 'O título entra na lista com o seu nome.',
  /** In her words, not the app's (#1357). */
  label: 'Título',
  submit: 'Buscar',
  nominate: 'Indicar',
  /** The Indicar's words, and "Não entra" on a film the check refused
   * (#1425). */
  buttonLabel: (wontEnter: boolean) => (wontEnter ? 'Não entra' : 'Indicar'),
  /** The Indicar's name for the reader. */
  buttonName: (title: string, wontEnter: boolean) =>
    wontEnter ? `${title} não entra` : `Indicar ${title}`,
  none: 'Nada no Catálogo com esse título.',
  short: 'Digite pelo menos 2 letras.',
  unavailable: 'Não deu para buscar agora. Tente de novo daqui a pouco.',
  /** The engine's refusal, the same on every screen (#1077): "Não deu
   * para indicar Cais 3: Veto de Iara a terror." */
  refused: (reason: string) => `Não deu para indicar ${reason}.`,
  /** The film she nominated, in a search: its button, off (#1298, #1357). */
  yours: 'Indicado por você',
  failed: 'Não deu para indicar agora. Tente de novo daqui a pouco.',
  year: (year: number | null) => (year === null ? '' : ` (${year})`),
  /** The film's line: "indicado por Iara", "indicado por você" (#935);
   * with the Climas the film is not, the Cartaz's "indicado por Iara, mas
   * não é leve" (#937). */
  by: (names: readonly string[], notMoods?: string) =>
    `indicado por ${andNames(names)}${notMoods ? `, mas não é ${notMoods}` : ''}`,
  /** After her Indicação went in (#935). */
  done: (title: string) => `Pronto: ${title} está na lista, indicado por você.`,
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
    hideOne: 'Esconder o filme',
  },
  show: {
    one: 'série',
    many: 'séries',
    the: 'as',
    them: 'Elas saem',
    Many: 'Séries',
    showOne: 'Mostrar a série',
    hideOne: 'Esconder a série',
  },
  anime: {
    one: 'anime',
    many: 'animes',
    the: 'os',
    them: 'Eles saem',
    Many: 'Animes',
    showOne: 'Mostrar o anime',
    hideOne: 'Esconder o anime',
  },
} as const

/** The Dono who looks, in place of her name (#1096). */
export const VOCE = 'Você'

export const SEEN_CHECK = {
  title: 'Quem já viu?',
  /** While her films are on the way, for the screen reader. */
  loading: 'Carregando os títulos',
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
      ? WORDS[kind].hideOne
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
      : `${starsLabel(Number(rating))} · mudar`,
  /** Over the marked films' Notas, under the grid (#1226): a film goes
   * with its Nota only (#1542). */
  ratingsLead: 'Dê a nota de cada um que marcou: sem nota, o título não vai.',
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

/** A digit key's Nota, as it is stored: 1 to 5 stars. */
export const digitRating = (key: string) =>
  /^[1-5]$/.test(key) ? Number(key) * 2 : null

export const GALLERY_RATING = {
  title: 'Dar notas',
  /** The shelf that opens the Sagas picker (#1508). */
  sagas: 'Sagas',
  /** Only where there is a keyboard, and not at a phone's width (#922, #968). */
  keys: 'No teclado, as teclas 1 a 5 dão as estrelas, e as setas andam de meia em meia.',
  /** Whose taste, for another Pessoa; her own page is just "Dar notas"
   * (#1558): "Avaliando o seu gosto" read as a judgment of her taste. */
  as: (name: string) => `Avaliando como ${name}`,
  /** The count and the goal as every screen says them (#923): the written
   * Notas, and apart the ones that wait for Pronto (#968). */
  progress: (rated: number, needed: number, self: boolean, waiting = 0) =>
    (rated >= needed
      ? `${notes(rated)}: já dá para acertar ${tasteOf(self)}`
      : `Mais ${notes(needed - rated)} e a gente começa a acertar`) +
    (waiting > 0 ? `. ${notes(waiting)} esperando o Pronto` : ''),
  /** Before the film's title in the strip's heading, for the screen
   * reader: the dialog's name is the heading, "Nota de <título>" (#1600). */
  stripLead: 'Nota de',
  notSeen: 'Não vi',
  /** A Já vi without a Nota (#1977). */
  seenNoRating: 'Vi sem nota',
  close: 'Fechar',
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
    const seenText = `${seen === 1 ? '1 título visto' : `${seen} títulos vistos`} sem nota`
    if (seen === 0) return `${saved}.`
    if (ratings === 0) return `${seenText} ${seen === 1 ? 'salvo' : 'salvos'}.`
    return `${saved} e ${seenText}.`
  },
  leave:
    'As notas ainda não foram salvas. Só o Pronto salva. Sair mesmo assim?',
  refusals: {
    pedido: 'Não deu para salvar. As notas chegaram incompletas.',
    alvo: 'Um dos títulos não está no Catálogo. Nada foi salvo.',
    dono: 'Esta Pessoa é Dono e dá notas pela própria conta.',
    pessoa: 'Essa Pessoa não existe mais.',
    ...SAVE_REFUSALS,
  },
  unavailable: 'Não deu para abrir os títulos agora.',
  unavailableHint: 'Tente de novo daqui a pouco.',
  empty: 'Nenhum título a avaliar com esses filtros.',
  /** A Pessoa with no birth year (#1222): open above the grid (#1278),
   * and "Não é criança" shuts it for an adult guest. */
  ageAsk: {
    summary: (name: string) => `${name} é criança?`,
    lead: (name: string) =>
      `Diga o ano em que ${name} nasceu, e os títulos daqui começam pelos da idade dela. Toda Sessão com ${name} também.`,
    notChild: (name: string) => `${name} não é criança`,
  },
} as const

// The Galeria's words (#556).

const thousands = (n: number) => n.toLocaleString('pt-BR')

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

export const GALLERY = {
  ...EXPLORE_WORDS,
  title: 'Galeria',
  lead: 'O Catálogo inteiro. Cada capa abre o título.',
  count: (n: number) => (n === 1 ? '1 título' : `${thousands(n)} títulos`),
  /** The count while a change of filters is on its way (#1040). */
  counting: 'Contando os títulos…',
  moreShows: 'Mais séries',
  /** While the list mixes films and séries (#2713). */
  titles: 'Títulos',
  moreTitles: 'Mais títulos',
  titlesEmpty: EXPLORE_WORDS.none,
  showsEmpty: 'Nenhuma série com esses filtros',
  showsEmptyHint: 'Tire um filtro, ou todos para ver as séries do Catálogo.',
  filters: 'Filtros',
  apply: 'Aplicar filtros',
  clear: 'Tirar os filtros',
  mood: 'Clima',
  decadeOf: LIST_FILTERS.decadeOf,
  country: 'País',
  language: 'Idioma original',
  rating: 'Nota mínima no IMDb',
  award: 'Prêmio',
  nominees: (award: string) => `${award} (indicados)`,
  /** Under "Classificação até" (#1102): the films with no rating are out,
   * on either side. */
  ageRatingHint: 'Título sem classificação fica de fora.',
  seen: 'Já vi?',
  /** The sheet's line under the services (#1177): why the button says
   * "até", in the visitor's words, not the sheet's own labels (#1239). */
  /** The row of logos over the grid (#1177): a tap turns the service's
   * filter on, another takes it out. */
  serviceRow: 'Onde assistir',
  /** With a service on, the offers that count (#1177). */
  offersHint: 'Sem escolher, contam assinatura e grátis.',
  /** Under a service, in place of the count: how far the pages looked, in
   * the order of the page. */
  looked: (n: number, sort: keyof typeof LOOKED_IN) =>
    `Procurei nos ${thousands(n)} ${LOOKED_IN[sort]} com esses filtros`,
  lookMore: 'Procurar mais',
  emptySoFar: 'Nenhum título nesses serviços até aqui',
  emptySoFarHint: 'Procure mais adiante, ou tire um serviço.',
  ratingOrder: 'Da maior para a menor nota do IMDb.',
  /** #1702: the order is the safe score, the prediction less its doubt;
   * #1703: over every film she has not rated, the ones with none last. */
  predictedRated:
    'Ordem pela nota segura: a prevista, descontada a dúvida. Sem os que já têm Nota; os sem Nota prevista vêm no fim.',
  /** #1703: until her first stored set is there, the page is Mais votados. */
  predictedComputing: EXPLORE_WORDS.computing,
  /** The default vote floor for sorting by the IMDb rating (#1700). */
  ratingFloor: (votes: number) =>
    `Da maior para a menor nota do IMDb, só títulos com ${votes >= 1000 && votes % 1000 === 0 ? `${votes / 1000} mil` : thousands(votes)} votos ou mais`,
  /** Explorar's search box (#1478). */
  /** With the search and filters on, nothing left: the search alone. */
  searchWithoutFilters: EXPLORE_WORDS.everywhere,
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
  more: 'Mais filmes',
  /** While the next page comes (#894). */
  loadingMore: 'Carregando mais títulos…',
  /** The next page did not come. */
  moreFailed: 'Não deu para trazer mais títulos.',
  /** Why a card's sheet changed nothing. */
  markFailed: SAVE_REFUSALS.indisponivel,
  /** The menu's Indicação (#567): one row per open Session, or a new one
   * like the film. */
  nominate: 'Indicar para a Sessão',
  nominateTo: (day: string, others: readonly string[]) =>
    others.length === 0
      ? `Sessão de ${day}`
      : `Sessão de ${day} com ${listed(others)}`,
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

// What a card's sheet posts (#562, #566, #2968): `card-marks.ts` keeps what each card says since.

function valueOf(form: FormData, key: string) {
  const value = form.get(key)
  return typeof value === 'string' ? value : ''
}
async function quick(form: FormData, person: string, gallery: string) {
  const title = valueOf(form, '_title')
  const input: import('@filmes/finder/edits').FilmInput =
    gallery === 'list'
      ? {
          gallery,
          title,
          action: form.get('lista') === 'sim' ? 'quero-ver' : 'tirar-da-lista',
        }
      : form.has('desfazer')
        ? {
            gallery: 'seen',
            action: 'desfazer',
            title,
            undo: form
              .getAll('desfazer')
              .filter((value) => typeof value === 'string')
              .join(','),
          }
        : {
            gallery: 'seen',
            action: 'registrar',
            title,
            rating: valueOf(form, 'nota'),
          }
  const result = await saveEdit({
    id: crypto.randomUUID(),
    person,
    film: valueOf(form, 'filme'),
    version: valueOf(form, '_version'),
    input,
  })
  return result.gallery
}
const formOf = (fields: ReadonlyArray<readonly [string, string]>) => {
  const form = new FormData()
  for (const [name, value] of fields) form.append(name, value)
  return form
}

const saidField = (said: SeenSaid) =>
  said === 'seen' ? 'sem' : said === 'rewatch' ? 'reveria' : String(said)

/** Her Já vi, or the Fatos "Desfazer" takes back, through the queue of
 * this device; nothing while it waits there. */
async function postSeen(
  person: string,
  film: MarkedFilm,
  fields: ReadonlyArray<readonly [string, string]>,
) {
  const form = formOf([
    ...fields,
    ['filme', film.id],
    ['_version', JSON.stringify(film.seen ?? null)],
    ['_title', film.title],
  ])
  try {
    const result = await quick(form, person, 'seen')
    return result && 'mark' in result ? result : undefined
  } catch {
    return { notice: GALLERY.markFailed }
  }
}

async function postList(person: string, film: MarkedFilm, on: boolean) {
  const service = importedFrom(film.watchlist)
  if (service && !on)
    return {
      notice: `${CARD_MENU.onImported(service)}. ${CARD_MENU.removeAt(service)}`,
    }
  const form = formOf([
    ['filme', film.id],
    ['lista', on ? 'sim' : 'nao'],
    ['_version', JSON.stringify(film.watchlist ?? null)],
    ['_title', film.title],
  ])
  try {
    const result = await quick(form, person, 'list')
    return result && 'watchlist' in result ? result : undefined
  } catch {
    return { notice: GALLERY.markFailed }
  }
}

/** A new Lista with the film, as `/listas` makes one (#2986). */
async function postNewList(person: string, film: MarkedFilm, title: string) {
  const made = await saveEdit({
    id: crypto.randomUUID(),
    person,
    ...newList(title, film.id),
  }).catch(() => ({ to: '' }))
  if ('listId' in made && made.listId) return {}
  return made.to === undefined ? undefined : { notice: NEW_LIST.failed }
}

/** Não vi and its Desfazer, as the film's page posts them (#2029): the
 * answer is the address that page would go to. */
async function postUnsee(film: string, action: 'nao-vi' | 'desfazer-nao-vi') {
  const answer = await filmActionSubmit(
    filmActionPath(film),
    formOf([['acao', action]]),
  ).catch(() => null)
  const said = answer && 'to' in answer && answer.to
  const query = new URL(said || '/?erro=indisponivel', 'https://app.invalid')
    .searchParams
  const { feito, erro, ate } = filmSearch(Object.fromEntries(query))
  if (!feito) return { notice: FILM_REFUSALS[erro ?? 'falha'] }
  return { due: ate ?? Date.now() + UNSEE_UNDO_MS }
}

/** What the cards of `person`'s pages post. */
export const cardSends = (person: string): CardSends => ({
  seen: (film, said) => postSeen(person, film, [['nota', saidField(said)]]),
  undo: (film, tokens) =>
    postSeen(
      person,
      film,
      tokens.map((token) => ['desfazer', token] as const),
    ),
  unsee: ({ id }) => postUnsee(id, 'nao-vi'),
  restore: ({ id }) => postUnsee(id, 'desfazer-nao-vi'),
  list: (film, on) => postList(person, film, on),
  newList: (film, title) => postNewList(person, film, title),
})

// The Galeria's pages as TanStack Query holds them (#894): one infinite query per address, which the route's loader
// fills and the screen grows as the grid scrolls. Client-safe.

/** How often a Galeria whose Notas previstas are being computed (#1703)
 * reads again: from the first page, so the pages it shows next are the
 * ranked ones. */
const COMPUTING_REFETCH_MS = 5000

/** The Galeria of `search`, a page at a time. */
export const galleryQuery = (
  search: GallerySearch,
  person?: string,
  /** The page of a studio, a country or a language it is on (#3817). */
  within?: Facet,
) => ({
  ...cursorListQuery(
    ['galeria', { search, person, within }],
    (cursor) => readGallery({ data: { search, cursor, within } }),
    (page: GalleryPage) => page.next,
  ),
  refetchInterval: (query: {
    state: { data?: { pages: ReadonlyArray<GalleryPage | null> } }
  }) =>
    query.state.data?.pages[0]?.computing === true
      ? COMPUTING_REFETCH_MS
      : false,
})

/** The header of the page of a studio, a country or a language (#3817). A
 * change of filters keeps it: it is of the whole page. */
export const facetQuery = (facet: Facet, person?: string) =>
  queryOptions({
    queryKey: ['galeria', 'pagina', { ...facet, person }],
    queryFn: () => readFacetPage({ data: facet }),
    staleTime: Number.POSITIVE_INFINITY,
  })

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

/** The filter sheet's count of the page's kind: none for films. */
export const nounOf = (search: GallerySearch) => {
  const kind = singleKind(search)
  if (kind === 'filme') return undefined
  return kind === 'serie'
    ? { one: 'série', many: 'séries', none: 'Nenhuma série' }
    : { one: 'título', many: 'títulos', none: 'Nenhum título' }
}

/** The words of the page's kind: films, Séries de TV (#531), or titles
 * where the kinds on mix both (#2713, #3172). */
export const titleWords = (search: GallerySearch) => {
  const kind = singleKind(search)
  if (kind === 'serie')
    return {
      list: KIND_WORDS.serie,
      more: GALLERY.moreShows,
      empty: GALLERY.showsEmpty,
      emptyHint: GALLERY.showsEmptyHint,
    }
  if (kind === 'filme')
    return {
      list: KIND_WORDS.filme,
      more: GALLERY.more,
      empty: GALLERY.empty,
      emptyHint: GALLERY.emptyHint,
    }
  return {
    list: kindSlot(search) === 'anime' ? KIND_WORDS.anime : GALLERY.titles,
    more: GALLERY.moreTitles,
    empty: GALLERY.titlesEmpty,
    emptyHint: GALLERY.emptyHint,
  }
}

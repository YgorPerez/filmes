// The title page's view model (#2153, ADR 0017): what the page of a film
// or a series shows beside its header, on the web, the phone and the TV.
// The server builds it once (frontend/src/platform/title-page.ts); the
// web's `/filme` and `/serie` and the app's `titulo` return what it built.
// Each host lays out the header (poster, title, facts) from its own card,
// which the app fills from the page's `header`, and plays the title its own
// way.

import type { ShowState } from './show-state.ts'
import type { TitlePrize, TitleScore } from './prizes.ts'
import { ALL_TAGS_PARAM } from './filter-fields.ts'
import type { Facet } from './facet-page.ts'
import { plural } from './words.ts'
import type { WatchOffers } from './watch-offers.ts'
import { EXPLORE_WORDS } from './explore-words.ts'
import { shortDate } from './dates.ts'
import { FEED_ITEM } from './feed-words.ts'
import {
  meanStars,
  meanStarsLabel,
  nearestHalf,
  starsAmount,
  starsText,
} from './stars.ts'
import type { TitleSaga } from './sagas.ts'
import type { TitleCard } from './title-card.ts'
import { reasonSections, type ReasonSection } from './title-reasons.ts'
import type { HiddenNoticeView, SocialCounts } from './social-views.ts'

/** Someone with a Perfil, as the social sections name her. */
export type TitlePerson = { readonly handle: string; readonly name: string }

/** Amigos que viram: the latest watch of each Pessoa she follows. */
export type FriendsWatchedView = {
  readonly film: string
  readonly friends: readonly {
    readonly person: TitlePerson
    readonly entry: {
      readonly id: string
      readonly target: string
      readonly watched: string | null
      readonly rating: number | null
      readonly rewatched: boolean
      readonly writeup: string | null
      readonly spoiler: boolean
    }
  }[]
  /** Their Notas' average, with 2 or more. */
  readonly average: number | null
}

/** A public Resenha of the title (#3832), written in the Finder. */
export type TitleWriteupView = {
  /** The watch's id and target: what its page and a Curtida name. */
  readonly id: string
  readonly target: string
  /** Her Avatar comes only to herself: to anyone else, her initial (#1951). */
  readonly person: TitlePerson & { readonly avatar?: string }
  /** The day she watched it; `null` for "não lembro". */
  readonly watched: string | null
  /** From 1 to 10. */
  readonly rating: number | null
  readonly rewatched: boolean
  readonly text: string
  readonly spoiler: boolean
  readonly counts: SocialCounts
  /** Only its author and the admins see an Oculto one. */
  readonly hidden?: HiddenNoticeView
}

/** The Resenhas of the title the reader may see. */
export type TitleWriteupsView = {
  /** All of them, on every page. */
  readonly total: number
  readonly items: readonly TitleWriteupView[]
  /** Whether she gives Curtidas and comments: only with a Conta. */
  readonly canReact: boolean
}

/** A page of them, once she asks for more than the first few. */
export type TitleWriteupsPage = TitleWriteupsView & {
  readonly next: string | null
}

/** The public Listas with the title and who has it among the Favoritos. */
export type TitleSocial = {
  readonly lists: {
    readonly film: string
    readonly title: string | null
    readonly kind: 'film' | 'show'
    readonly page: number
    readonly total: number
    readonly more: boolean
    readonly lists: readonly {
      readonly id: string
      readonly title: string
      readonly owner: TitlePerson
      readonly films: number
      readonly ranked: boolean
      readonly followed: boolean
    }[]
  }
  readonly favorites: {
    readonly film: string
    readonly total: number
    readonly friends: readonly TitlePerson[]
    readonly everyone: readonly TitlePerson[]
  }
}

/** How her Nota prevista came about (the engine's `predictionBreakdown`). */
export type PredictionBreakdownView = {
  readonly person: string
  readonly film: string
  readonly neighbors: number
  readonly raters: number
  readonly prediction: {
    readonly spread: {
      readonly min: number
      readonly median: number
      readonly max: number
    }
    readonly sharedFilms: number
    readonly raw: number
    readonly value: number
    readonly calibration: { readonly films: number; readonly shift: number }
    readonly confidence: {
      readonly value: number
      readonly deviation: number
      readonly residual: number
      readonly margin: number
      readonly safe: number
    }
  } | null
}

/** One line of "Por que", already in words. */
export type WhyLine = {
  readonly text: string
  /** It weighs against the title. */
  readonly against?: true
  /** Where it comes from, in words. */
  readonly source?: string
}

/** A row of the Ficha técnica in words: "Direção", "Ana Ruiz, Rui Tavares". */
export type FichaRow = {
  readonly label: string
  readonly value: string
  /** People with a filmography, in display order together with unlinked names. */
  readonly credits?: readonly CastEntry[]
  /** The names of `value`, when there are more of them than the row shows. */
  readonly names?: readonly string[]
  /** Each country, language or studio, with its page (#3818), the code of a
   * country's flag and a studio's logo. */
  readonly links?: readonly {
    readonly name: string
    readonly facet?: Facet
    readonly code?: string
    readonly logo?: string
  }[]
  /** What it is drawn as (#4524), portraits of `credits` or tiles of `links`;
   * absent for a row in words. An app from before it reads the words. */
  readonly look?: 'faces' | 'studios' | 'countries'
}

/** A name of the title she opens the page of (#4518), and where on the title
 * it is. */
export type CreditVisit = {
  id: string
  name: string
  photo?: string
  /** The row of the Ficha técnica she was on. */
  role?: string
}

export const creditTab = (visit: CreditVisit): TitleTab =>
  visit.role ? 'about' : 'cast'

export const nameStatement = (text: string) => `Você disse: “${text}”`

type NameRole =
  | 'director'
  | 'writer'
  | 'cast'
  | 'cinematography'
  | 'producer'
  | 'originalAuthor'
  | 'editor'
  | 'casting'
  | 'productionDesigner'
  | 'costumeDesigner'
  | 'crew'
  | 'music'

type NameFilm = {
  readonly id: string
  readonly kind: 'film' | 'show'
  readonly anime?: true
  readonly title: string
  readonly originalTitle: string | null
  readonly year: number | null
  readonly imdbRating: number | null
  readonly imdbRatingText: string | null
  readonly votes: number
  readonly votesText: string
  readonly billing: number | null
  readonly viewer: {
    readonly rating: number | null
    readonly seen: boolean
  } | null
}

type NamePage = {
  readonly id: string
  readonly name: string
  readonly roles: readonly {
    readonly role: NameRole
    readonly films: readonly NameFilm[]
  }[]
  readonly withPeople: boolean
  readonly viewer: {
    readonly person: string
    readonly links: readonly {
      readonly role: NameRole
      readonly factor: number
    }[]
    readonly statements: readonly {
      readonly text: string
      readonly date: string
      readonly source: string
    }[]
  } | null
  readonly person: {
    readonly photo: string | null
    readonly birthday: string | null
    readonly placeOfBirth: string | null
    readonly biography: {
      readonly text: string
      readonly language: 'pt' | 'en'
      readonly more: boolean
    } | null
  } | null
  readonly attributions: readonly {
    readonly source: string
    readonly text: string
  }[]
}

/** What the name's card draws. */
interface NameCardShows {
  readonly revision: 1
  readonly name: string
  /** The TMDB photo, or null for the initials. */
  readonly photo: string | null
  /** "Direção · 12 filmes"; null when the name has no film. */
  readonly role: string | null
  readonly films: ReadonlyArray<{
    readonly id: string
    readonly title: string
    readonly poster: string | null
  }>
}

/** The name page's preview: what `linkPreview` takes. */
export interface NamePreview {
  readonly path: string
  readonly title: string
  readonly description: string
  readonly card: { readonly path: string; readonly shows: NameCardShows }
}

/** The web grid keeps all roles. A native page carries the same fields
 * for its window of titles, with the preview of the whole permitted grid. */
export type NameRead<Page extends NamePage = NamePage> = {
  readonly page: Page
  readonly filters: readonly {
    readonly label: string
    readonly selected: boolean
    readonly next?: string
  }[]
  readonly weights: readonly string[]
  readonly covers: Readonly<Record<string, string | null>>
  readonly preview: NamePreview
  readonly total: number
  readonly size: number
}

/** What the apps from before the page of a person (#4518) show in a sheet. */
export type Filmography = Partial<NameRead> & {
  name: string
  photo?: string
  biography?: string
  titles: readonly TitleCard[]
  total: number
  size: number
}

/** Someone of the cast: her `/nome` id when the Catálogo has one. */
export type CastEntry = {
  readonly id?: string
  readonly name: string
  readonly photo?: string
  readonly character?: string
}

type ScoreLink = { readonly label: string; readonly url: string }
export type AnimeScores = {
  readonly visible: readonly ScoreLink[]
  readonly more: readonly ScoreLink[]
}

export type AnimeTheme = {
  readonly label: string
  readonly name: string
  readonly artist: string
  readonly video: string | null
  readonly song: string | null
}

export function themeLinks({ video, song }: AnimeTheme) {
  return [
    ...(song ? [{ label: 'Ouvir', url: song }] : []),
    ...(video ? [{ label: 'AnimeThemes', url: video }] : []),
  ]
}

/** The Catálogo's part, with spoilers filtered for this viewer. Empty facts are left
 * out, so the page stays light. */
export type TitleAbout = {
  /** "Livre", "14 anos", or another country's "12 (Alemanha)". */
  readonly ageRating?: string
  readonly brazilianRating?: import('./details-panel.ts').AgeRating
  readonly backdrop?: string
  /** Its title as the film draws it (#3959): `film-logo.tsx`. */
  readonly logo?: string
  /** "81 mil votos" on the IMDb. */
  readonly votes?: string
  readonly imdbUrl: string
  /** Its page on each connected service that brought it to her: "Simkl", whose
   * rules ask for the link where its data shows (#4231). */
  readonly services?: readonly {
    readonly name: string
    readonly page: string
  }[]
  readonly trailer?: string
  /** It has videos besides the trailer (#3838), which the page reads when
   * their section comes near. */
  readonly otherVideos?: true
  readonly animeScores?: AnimeScores
  readonly watchOrder?: readonly {
    card: TitleCard
    label: string
    next: boolean
    simkl?: string
  }[]
  readonly animeThemes?: readonly AnimeTheme[]
  /** When it opens in Brazil (#3812): "No Brasil: 1 ago 2019 nos cinemas". */
  readonly brazil?: string
  /** TMDB has its dates in other countries, which the page reads when
   * their section comes near. */
  readonly foreignReleases?: true
  /** It has other names in other countries (#3815), which the page reads
   * when their section comes near. */
  readonly otherTitles?: true
  readonly sourceWorks?: readonly string[]
  readonly voices?: readonly { id: string; name: string; character: string }[]
  readonly animeTags?: readonly {
    tag: string
    label: string
    spoiler: boolean
  }[]
  readonly ficha?: readonly FichaRow[]
  /** Someone is on the Ficha's crew: she may open the whole of it (#3814). */
  readonly fullCrew?: true
  /** The languages it was made in, `code` as the player asks for one. */
  readonly originalLanguages?: readonly { readonly code?: string }[]
  readonly cast?: readonly CastEntry[]
  /** The film series and the TMDB collection it is in, the shortest first
   * (#4535). */
  readonly sagas?: readonly TitleSaga[]
  /** The same without the page's own film, for an app from before #4535:
   * "Série: …", "Da coleção …". */
  readonly related?: readonly {
    readonly heading: string
    readonly films: readonly TitleCard[]
  }[]
  /** The same work under its other IMDb id (#3377). */
  readonly otherRelease?: { readonly words: string; readonly card: TitleCard }
  /** Its prizes and then its lists, and the critics' scores (#4526). */
  readonly prizes?: readonly TitlePrize[]
  readonly scores?: readonly TitleScore[]
  /** The same two in sentences, for an app from before #4526: "indicado à
   * Palma de Ouro", "93% no Rotten Tomatoes". */
  readonly distinctions?: readonly string[]
  readonly critics?: readonly string[]
}

/** What she may do on the title from the page. */
export type TitleAction =
  | {
      readonly kind: 'want' | 'unwant' | 'veto' | 'skipFiller' | 'includeFiller'
    }
  | { readonly kind: 'unveto'; readonly id: string; readonly text: string }

/** Her part of the page: none for a visitor. */
export type TitleYou = {
  readonly version?: string
  readonly watched?: boolean
  /** Why Não vi cannot take her Já visto out (#2853): an import or a Sessão
   * gave it. None when it can. */
  readonly seenElsewhere?: string
  /** Her Nota prevista, while she has no Nota of her own. */
  readonly predicted?: {
    readonly value: number
    readonly confidence: number
    /** "Nota prevista para você: 8,3, com 84% de confiança, …". */
    readonly caption: string
  }
  /** How it came about, with the Nota prevista. */
  readonly breakdown?: PredictionBreakdownView
  /** "Por que pode ser para você", or "O que o Finder sabe". */
  readonly whyTitle: string
  readonly why: readonly WhyLine[]
  /** What the page shows in the place of `why`, which stays for an app from
   * before #3825. Empty without a reason. */
  readonly reasons?: readonly ReasonSection[]
  /** Her Nota, 1 to 10. */
  readonly derived?: boolean
  readonly rating?: number
  /** Her facts on the title, in words: "Você já viu · 20 nov". */
  readonly facts?: readonly string[]
  /** What an app from before #4225 knows; `titleActions` has all of them. */
  readonly actions: readonly TitleAction[]
  /** Only on a show with fillers (#4201): whether they are passed. */
  readonly skipsFiller?: boolean
  /** Only on a série (#4190): the one she said, or null. Its buttons are
   * `showStateChoices`. */
  readonly showState?: ShowState | null
}

/** What the app's header shows of a title, for a page opened with no card or
 * with one that lacks some of it (#3457). */
export type TitleHeaderFacts = {
  readonly poster?: string
  readonly originalTitle?: string
  /** The second name of the profile that opened it (#4187). */
  readonly secondTitle?: string
  readonly seasons?: number
  readonly runtimeMinutes?: number
  readonly imdbRating?: number
  readonly genres?: readonly string[]
  readonly synopsis?: string
}

/** `film` with what its card lacks taken from the page. */
export function filledFilm<F extends object>(
  film: F,
  page?: Pick<TitlePage, 'header' | 'year'>,
): F & TitleHeaderFacts {
  return {
    ...(page?.year != null && { year: page.year }),
    ...page?.header,
    ...(Object.fromEntries(
      Object.entries(film).filter(([, value]) => value != null),
    ) as F),
  }
}

/** The title page as she sees it. */
export type TitlePage = {
  readonly viewerProgress?: ShowProgressView
  readonly progress?: import('./personal').ShowProgress
  readonly id: string
  readonly kind?: 'show'
  /** Only on an anime (#3188). */
  readonly anime?: boolean
  /** Its name and year, for a page a link opened with no card (#2755);
   * a page kept from before they came has neither. */
  readonly title?: string
  readonly year?: number | null
  /** Only in the app's; the web's header reads the engine's page. */
  readonly header?: TitleHeaderFacts
  readonly about: TitleAbout
  readonly watch?: WatchOffers
  readonly social?: TitleSocial
  readonly friends?: FriendsWatchedView
  /** The first few of the Finder's Resenhas; absent with none. */
  readonly writeups?: TitleWriteupsView
  /** The page has the reviews from Trakt (#3833), read as she comes near them. */
  readonly outside?: boolean
  /** The page has Notícias (#3850), read as she comes near them. */
  readonly news?: true
  readonly you?: TitleYou
}

/** What an action of the page answers: what changed, in words (the web's
 * notice), and the page again. */
export type TitleActionDone = {
  readonly notice: string
  readonly page: TitlePage
  /** After Não vi: how long, in ms, its Desfazer lasts. */
  readonly undoMs?: number
}

// The words of the page every host says the same.

const isYou = (who: string) => who === 'Você'

/** Below this many raters the Nota prevista is less sure (#1793). */
const FEW_RATERS = 3

/** The least a Calibração moves a Nota that a sentence can say: 0,1 star. */
const SMALLEST_SHIFT = 0.1

/** How a Nota prevista came about (#651), a sentence each. `who` is "Você"
 * or her name. */
export const BREAKDOWN = {
  title: 'Como chegamos nisso',
  raters: (raters: number, neighbors: number) =>
    `${raters} de ${plural(neighbors, 'pessoa', 'pessoas')} de gosto parecido ${raters === 1 ? 'deu' : 'deram'} nota a este título.`,
  spread: (
    who: string,
    raters: number,
    { min, median, max }: { min: number; median: number; max: number },
  ) => {
    const scale = isYou(who) ? 'Na sua escala' : `Na escala de ${who}`
    if (raters === 1) return `${scale}, ela daria ${starsAmount(min)}.`
    return min === max
      ? `${scale}, todas dariam ${starsAmount(min)}.`
      : `${scale}, dariam de ${meanStars(min)} a ${starsAmount(max)}; no meio, ${meanStars(median)}.`
  },
  shared: (who: string, raters: number, films: number) =>
    `${raters === 1 ? 'Ela tem' : 'Cada uma tem'} por volta de ${plural(Math.round(films), 'título', 'títulos')} em comum com ${isYou(who) ? 'você' : who}.`,
  few: (raters: number) =>
    `Com ${raters === 1 ? 'uma pessoa só' : 'só duas pessoas'}, a confiança fica baixa: elas não dizem quanto as outras discordariam.`,
  steps: (raw: number, value: number) =>
    `Antes da Calibração: ${meanStars(raw)} · depois: ` +
    (meanStars(value) === starsText(value)
      ? `${starsAmount(value)}.`
      : `${meanStars(value)}, que arredondamos para ${starsAmount(nearestHalf(value))}.`),
  calibration: (who: string, films: number, shift: number) => {
    const theirs = isYou(who) ? 'Seus vizinhos' : `Os vizinhos de ${who}`
    const than = isYou(who) ? 'você' : who
    if (films === 0)
      return `Sem títulos ${isYou(who) ? 'seus' : `de ${who}`} para comparar, fica a nota dos vizinhos.`
    // Under this, the shift would read as no star at all.
    if (shift <= -SMALLEST_SHIFT)
      return `${theirs} dão notas mais altas que ${than}: descontamos ${starsAmount(-shift)}.`
    if (shift >= SMALLEST_SHIFT)
      return `${theirs} dão notas mais baixas que ${than}: somamos ${starsAmount(shift)}.`
    return `Com ${plural(films, 'título', 'títulos')} para comparar, a Calibração não mexe nesta nota.`
  },
  confidence: (
    who: string,
    confidence: number,
    deviation: number,
    margin: number,
    residual = 0,
  ) =>
    `Confiança: ${Math.round(confidence * 100)}%. É a chance de ${isYou(who) ? 'a sua nota' : `a nota de ${who}`} ficar a até ${starsAmount(margin)} desta: sobe com mais vizinhos e quando eles concordam (as notas deles variam ${starsAmount(deviation)} para cima ou para baixo)${residual > 0 ? ` e cai quando a previsão erra ${isYou(who) ? 'as suas notas' : `as notas de ${who}`} (nos filmes ${isYou(who) ? 'a que você deu nota' : 'a que deu nota'}, ela erra ${starsAmount(residual)} em média).` : '.'}`,
  safe: (safe: number) =>
    `Nota segura: ${starsAmount(safe)}, a prevista descontada a dúvida. É a ordem pela Nota prevista no Explorar.`,
  none: 'Hoje não há vizinhos de gosto que bastem para explicar esta nota.',
} as const

/** The sentences of "Como chegamos nisso", in the order every host shows
 * them; one sentence when too few neighbours rated the title. */
export function breakdownLines(
  breakdown: PredictionBreakdownView,
  who = 'Você',
): string[] {
  const { prediction, raters, neighbors } = breakdown
  if (prediction === null) return [BREAKDOWN.none]
  const { confidence, calibration } = prediction
  return [
    BREAKDOWN.raters(raters, neighbors),
    BREAKDOWN.spread(who, raters, prediction.spread),
    BREAKDOWN.shared(who, raters, prediction.sharedFilms),
    ...(raters < FEW_RATERS ? [BREAKDOWN.few(raters)] : []),
    BREAKDOWN.steps(prediction.raw, prediction.value),
    BREAKDOWN.calibration(who, calibration.films, calibration.shift),
    BREAKDOWN.confidence(
      who,
      confidence.value,
      confidence.deviation,
      confidence.margin,
      confidence.residual,
    ),
    BREAKDOWN.safe(confidence.safe),
  ]
}

/** Her sections on a title page; on one an older server built or this device
 * kept, its old lines, each on its side. */
export const reasonsOn = (you: TitleYou): readonly ReasonSection[] =>
  you.reasons ??
  reasonSections(
    you.why.map(({ text, source, against = false }) => ({
      text,
      against,
      ...(source && { source }),
    })),
    you.watched ?? false,
  )

/** The words of the title page on the phone and the TV. */
export const TITLE_PAGE = {
  animeScores: 'Notas do público',
  moreScores: 'Mais notas',
  fewerScores: 'Menos notas',
  watchOrder: 'Ordem para assistir',
  animeThemes: 'Aberturas e encerramentos',
  predicted: 'Nota prevista',
  /** What was written of the title in the Finder (#3832). */
  writeups: {
    title: 'Resenhas do Finder',
    all: (total: number) => `Ver todas as ${total.toLocaleString('pt-BR')}`,
    more: 'Carregar mais',
    failed: 'Não deu para trazer mais.',
    /** After the author's name: when she watched it. */
    when: ({
      watched,
      rewatched,
    }: Pick<TitleWriteupView, 'watched' | 'rewatched'>) => {
      const verb = rewatched ? 'reviu' : 'viu'
      return watched === null
        ? `${verb} · ${FEED_ITEM.forgot}`
        : `${verb} em ${shortDate(watched)}`
    },
    /** What a screen reader hears of `open` and `whole`. */
    of: (words: string, name: string) => `${words} de ${name}`,
    open: 'Abrir a Resenha',
    /** The name of the sheet with one, and of the app's page of its comments. */
    by: (name: string) => `Resenha de ${name}`,
  },
  /** The reviews from Trakt (#3833), which it calls comments. */
  outside: {
    title: 'Resenhas do Trakt',
    /** On one with spoilers in its text. */
    spoilers: 'Mostrar spoilers do texto',
    open: 'Abrir no Trakt',
    translation: {
      make: 'Traduzir',
      download:
        'Ao traduzir, o navegador pode baixar o idioma e usar dados móveis.',
      making: 'Preparando a tradução…',
      made: 'Tradução automática',
      original: 'Mostrar original',
      again: 'Mostrar tradução',
      failed: 'A tradução não funcionou.',
    },
    /** What a screen reader hears of a button of one review. */
    of: (words: string, author: string) => `${words}: ${author}`,
  },
  spoiler: 'Tem spoiler',
  showSpoiler: 'Mostrar spoiler',
  cast: 'Elenco',
  ficha: 'Ficha técnica',
  demographic: 'Público',
  voices: 'Vozes',
  animeTags: 'Tags do AniList',
  spoilerTags: 'Tags com spoilers',
  /** From the entry shown to the other release, or back to the original (#3377). */
  otherRelease: (other: {
    readonly title: string
    readonly year: number | null
    readonly shown: boolean
  }) =>
    `${other.shown ? 'Lançamento original' : 'Outro lançamento'}: ${other.title}${other.year === null ? '' : ` (${other.year})`}`,
  /** Over the Parecidos: the new Sessão with the title as its Parecido. */
  similar: EXPLORE_WORDS.similar,
  /** The ⋯ with the title's rare actions. */
  more: 'Mais opções',
  failed: 'Não foi possível salvar. Tente novamente.',
} as const

/** How long Não vi's Desfazer lasts, as the server holds it. */
/** What only the app says on the page: apart, so that the site does not load
 * it. */
export const APP_TITLE_PAGE = {
  rating: (rating: string) => `Classificação: ${rating}`,
  friends: 'Amigos que viram',
  imdb: 'Abrir no IMDb',
  lists: (total: number) => `Em ${plural(total, 'Lista', 'Listas')}`,
  listOf: (name: string, films: number) =>
    `de ${name} · ${plural(films, 'título', 'títulos')}`,
  favorites: (total: number) =>
    `Nos Favoritos de ${plural(total, 'pessoa', 'pessoas')}`,
  /** This phone sends it once there is a connection. */
  pending: 'Salvo neste aparelho. O Finder envia quando a conexão voltar.',
  writeups: {
    profile: (name: string) => `Ver o Perfil de ${name}`,
  },
  /** On the phone, where the text goes to that app. */
  translateElsewhere: 'Traduzir no Google Tradutor',
  /** On the phone, where the site's page of the title opens over the app. */
  translateInChrome: 'Tentar traduzir no Chrome',
  friendsAverage: (average: number) =>
    `Média dos amigos: ${meanStarsLabel(average)}`,
  notOpened: {
    imdb: 'Não foi possível abrir o IMDb.',
    /** The page of a review from Trakt, or a link of its text. */
    link: 'Não foi possível abrir o link.',
    translator: 'Não foi possível abrir o Google Tradutor.',
    chrome: 'Não foi possível abrir o Chrome.',
  },
} as const

export const UNDO_MS = 10_000

/** A menu exists only for three actions or more (map #2937, D37); fewer are
 * written out. */
export const inMenu = (actions: number) => actions >= 3

/** The parts of a title's page (map #2937, D25), one at a time under tabs
 * that stay at its top. */
export type TitleTab = 'episodes' | 'about' | 'cast' | 'similar'

export const TITLE_TABS: Readonly<Record<TitleTab, string>> = {
  episodes: 'Episódios',
  about: 'Sobre',
  cast: 'Elenco',
  similar: 'Parecidos',
}

/** The two views of the Parecidos (#3842): every title in one grid, and the
 * same ones in rows by theme. */
export type SimilarView = 'all' | 'themes'

export const SIMILAR_VIEWS: Readonly<Record<SimilarView, string>> = {
  all: 'Todos',
  themes: 'Por tema',
}

export const SIMILAR_VIEW_LABEL = 'Ver os parecidos'

/** A row of "Por tema": its name opens Explorar with `tags`, all of them when
 * they are two or three (#3843). */
export type SimilarThemeRow = {
  tags: readonly string[]
  /** In Portuguese, in lower case. */
  label: string
  titles: readonly TitleCard[]
}

/** The filters of Explorar a theme's name opens. */
export const themeFilters = (tags: readonly string[]) => ({
  tag: tags.join(','),
  ...(tags.length > 1 && { [ALL_TAGS_PARAM]: 'sim' as const }),
})

/** The tabs a title has, in order; it opens on the first. One with nothing
 * in it is not there. */
export function titleTabs(title: {
  kind: 'film' | 'show'
  cast: number
  /** How many Parecidos were found, once they are read. */
  similar: number
}) {
  const has: Record<TitleTab, boolean> = {
    episodes: title.kind === 'show',
    about: true,
    cast: title.cast > 0,
    similar: title.similar > 0,
  }
  return (Object.keys(TITLE_TABS) as TitleTab[]).filter((tab) => has[tab])
}

/** What a line of the TV's list opens (#3964): the tabs, and Por que, which
 * the phone and the site have in Sobre. */
export type TvSection = TitleTab | 'why'

export const TV_SECTIONS: Readonly<Record<TvSection, string>> = {
  ...TITLE_TABS,
  why: 'Por que',
}

/** The sections a title has on the TV, in the list's order. */
export const tvSections = ({
  why,
  ...title
}: Parameters<typeof titleTabs>[0] & {
  /** The page has reasons for her. */
  why: boolean
}) =>
  titleTabs(title).flatMap((tab): TvSection[] =>
    tab === 'about' && why ? ['why', tab] : [tab],
  )

/** A role of the Ficha shows this many names, and the rest on a tap. */
const FEW_NAMES = 3

export const firstNames = <T>(names: readonly T[]) => ({
  shown: names.slice(0, FEW_NAMES),
  more: Math.max(0, names.length - FEW_NAMES),
})

export const moreNames = (count: number) => `mais ${count}`

const ACTIONS = {
  skipFiller: 'Pular fillers',
  includeFiller: 'Incluir fillers',
  want: 'Quero ver',
  unwant: 'Tirar da minha lista',
  veto: 'Nunca mais',
  unveto: (text: string) => `Tirar o Veto “${text}”`,
} as const

/** What she may do from the page, Pular fillers with it. */
export const titleActions = ({
  actions,
  skipsFiller,
}: Pick<TitleYou, 'actions' | 'skipsFiller'>): readonly TitleAction[] =>
  skipsFiller === undefined
    ? actions
    : [{ kind: skipsFiller ? 'includeFiller' : 'skipFiller' }, ...actions]

export const actionLabel = (action: TitleAction) =>
  action.kind === 'unveto' ? ACTIONS.unveto(action.text) : ACTIONS[action.kind]

/** One key for an action and its undo: pressed, it changes its words and
 * keeps its place and the TV's focus (#2884). */
export function actionKeys(actions: readonly TitleAction[]) {
  let vetoed = false
  return actions.map((action) => {
    if (action.kind === 'want' || action.kind === 'unwant') return 'want'
    if (action.kind === 'skipFiller' || action.kind === 'includeFiller')
      return 'filler'
    const first = !vetoed
    vetoed = true
    return !first && action.kind === 'unveto' ? 'veto ' + action.id : 'veto'
  })
}

export type ShowProgressView = Pick<
  import('./personal').ShowProgress,
  'watched' | 'next'
> & {
  readonly interrupted?: string
}

export const startOverLabel = 'Começar do início'
export const chooseEpisode = 'Escolher episódio'
export const caughtUpLabel = 'Você está em dia'

/** Only episodes the host can play, in catalog order. A gap in history
 * after the last numbered episode is not proof of completion. */
export function showAction<
  T extends { episode: string; code: string | null; skipFiller?: boolean },
>(
  available: readonly T[],
  viewerProgress?: ShowProgressView,
  interrupted = viewerProgress?.interrupted,
) {
  const paused = available.find((e) => e.episode === interrupted)
  const next = viewerProgress?.next
  const item =
    paused ??
    (next
      ? available.find(
          (e) =>
            !e.skipFiller &&
            e.code &&
            e.code.localeCompare(next, 'pt-BR', { numeric: true }) >= 0,
        )
      : undefined)
  const watched = new Set(viewerProgress?.watched)
  return {
    play: item?.code
      ? {
          item,
          label: (paused ? 'Continuar ' : 'Assistir ') + item.code,
          /** In the middle: it may also start over (#3965). */
          stopped: !!paused,
        }
      : undefined,
    caughtUp:
      !item &&
      !interrupted &&
      available.length > 0 &&
      available.every((e) => e.skipFiller || watched.has(e.episode)),
  }
}

/** The seasons with the one she was sent to (#4085), empty while the Catálogo
 * has no episode of it: a season is a Lançamento before that. */
export const withSeason = <E>(
  seasons: readonly { number: number; episodes: readonly E[] }[],
  season?: number,
) =>
  season === undefined ||
  seasons.length === 0 ||
  seasons.some(({ number }) => number === season)
    ? seasons
    : [...seasons, { number: season, episodes: [] }].sort(
        (a, b) => a.number - b.number,
      )

/** What stands in the place of its episodes. */
export const emptySeason = (number: number) =>
  `Ainda não temos os episódios da Temporada ${number}.`

export function seasonFor<
  T extends {
    number: number
    episodes: readonly { episode: string; code: string | null }[]
  },
>(
  seasons: readonly T[],
  current?: number,
  viewer?: { interrupted?: string; next?: string | null },
) {
  return (
    seasons.find((row) => row.number === current) ??
    (viewer?.interrupted
      ? seasons.find((row) =>
          row.episodes.some((item) => item.episode === viewer.interrupted),
        )
      : undefined) ??
    (viewer?.next
      ? seasons.find((row) =>
          row.episodes.some((item) => item.code === viewer.next),
        )
      : undefined) ??
    seasons[0]
  )
}

/** Where an open season's cards start (#2976): at the episode she stopped in,
 * else at her next one, so the first card is the one to play. The ones before
 * it wait behind `earlierEpisodes`. */
export function seasonStart(
  episodes: readonly { episode: string; code: string | null }[],
  viewer?: { interrupted?: string; next?: string | null },
) {
  const stopped = episodes.findIndex((e) => e.episode === viewer?.interrupted)
  if (stopped >= 0) return stopped
  const next = viewer?.next
  return next
    ? Math.max(
        0,
        episodes.findIndex((e) => e.code === next),
      )
    : 0
}

export const earlierEpisodes = (count: number) =>
  count === 1
    ? 'Ver o episódio anterior'
    : `Ver os ${count} episódios anteriores`

export const hideEarlier = 'Recolher os anteriores'

export const seasonLabel = (number: number) =>
  'Escolher temporada. Temporada ' + number

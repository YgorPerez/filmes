import type { SecondTitle } from '../catalog/title.ts'
import type { LinkDetail } from '../evidence/link-group.ts'
import type { ReasonDetail, ReasonPicture } from '../evidence/reasons.ts'
import type { Strength } from '../evidence/ruler.ts'
import type { ChildRating } from '../recommendation/constraints/filters.ts'
import type { Panel, PanelSlider } from '../recommendation/programs.ts'
import type { DropCause } from '../recommendation/kept.ts'
import type { ReasonKind } from '../recommendation/reason.ts'
import type { WatchProviders } from '../sources/watch-providers.ts'
import type { FilmDetails } from '../catalog/film-details.ts'
import type { ReportLevel } from '../sessions/facts.ts'
import type { BillboardRemoved } from './wording.ts'

// The Cartaz [billboard] of a Session (`cartaz/__init__.py`), as data: what the React Cartaz (#114) and the MCP
// Apps view (#111) render, with no HTML.
//
// Once the Session has its Feedback, the chosen film carries each Presente's Nota prevista as the version stored
// it, next to her Reação (#264): what was expected beside what came. A chosen film with no card (outside the
// Recomendação, or left out of the films shown) has a block of its own, `chosen`.
//
// Every text the page shows comes from here: the reading of the request at the top, the line of what left the
// previous version and why, each film's header and, in "Por que cada um vai gostar", the strongest Evidence of each
// Presente. Presentes with the same Evidence share a line; who has no Fato is on a line of her own.
//
// The Evidence comes from the Session's body. The header (genres, rating, poster, Portuguese title, synopsis) is
// rebuilt from the database and the TMDB, which answers from the cache; so is the trailer (#289), a YouTube link
// only when TMDB has one, and the synopsis falls back to the English overview when TMDB has no pt-BR one (#385);
// where to watch it in Brazil (#478) is there only when TMDB knows the film, all kinds empty when it has no entry
// for Brazil. The sources' attributions stay out, as in the Markdown answer (the Dono's decision of 2026-11-21).
//
// In a version redone with `keep` (#59), a film that came in is `new`, and `dropped` says what left and why ("Teo
// não viu Cais 2" for the Série na ordem, #165). While the similar holds in the Session (#68), the top reads
// "parecidos com X", and a Série na ordem out of its default mode says the mode; a stored Restrição that no longer
// exists (the legacy no_repeat) is left out.
//
// The Cartaz also carries the Climas the version asked and the whole vocabulary, in the file's order: the chips the
// Dono toggles to ask for another Clima (#179), which the text's `clima:` line takes back.
//
// The films go in sections by Motivo [reason] (#183): neighbouring films with the same Motivo share a title
// ("Porque você gosta de Helena Prado"), and the Aposta has its own. The order and the number of films do not
// change, so a Motivo that comes back after another opens a section again, marked `again`. The Motivo is the one
// the Session file kept for each film when the Recomendação was made; a Session from before has no sections.
//
// While the Session is open, `tonight` carries Hoje é este (#398): the first film of the group order from the Votos
// so far (before any Voto, of the current order), or the one a Dono confirmed, with its section's title as its
// Motivo.
//
// With `shown` (IMDb ids), the Cartaz has only those films of the Recomendação, in that order and numbered from 1:
// the list the Dono sees. `billboard` then records them in `shown` (`sessao.mostrar`).

/** A Presente, as the Cartaz shows her. */
export interface BillboardPerson {
  readonly slug: string
  readonly name: string
  /** "Você" for the Dono, else her name. */
  readonly label: string
  /** The shortest start of her name no other Presente's starts with
   * ("Léo" and "Lopo" are "Lé" and "Lo"). */
  readonly initial: string
  /** 1 to `PERSON_COLORS`. */
  readonly color: number
  readonly owner: boolean
}

/** The reading of the request, at the top. */
export interface BillboardRequest {
  /** What the Dono typed or said, if anything. */
  readonly speech: string | null
  /** What she added from the Cartaz since, in order (#272). */
  readonly additions: ReadonlyArray<string>
  /** "Você", "Iara", "Vocês dois"... */
  readonly who: string
  /** What follows `who`, joined by " · " on the page: the maximum
   * duration, the minimum IMDb rating, the Climas, the Restrições' labels
   * and the Regra. */
  readonly parts: ReadonlyArray<string>
  /** The part of `parts` that is the IMDb floor, which holds for every
   * Recomendação and so is no limit of this night: the label leaves it
   * out. Absent when the Dono asked a Nota mínima (#648), which the label
   * says (#1092). */
  readonly floor?: string
  /** "Só filmes que ninguém viu" (`unseen`) is on, as it is unless the
   * Dono turned it off (#996): a Já vi on the Cartaz marks the film's
   * Trocar (#326). */
  readonly unseen: boolean
  /** With the `child` Restrição: the highest rating it lets in ("L",
   * "10"), so the page can say it (#1094). */
  readonly childMaxRating?: string
  /** With the `child` Restrição: the youngest child's age it reads, 0
   * with no age, so the page says the limit with it (#1212). */
  readonly childAge?: number
}

/** A film of the previous version that left, with the reason as the page
 * writes it ("você já viu", "trocado", "até 1h50", "seu Veto: “...”"). */
export type BillboardDropped = {
  readonly position: number
  readonly id: string
  readonly title: string
  readonly secondTitle?: string
  readonly reason: string
} & DropCause

/** An earlier version of the Session (#1092). */
export interface BillboardEarlier {
  readonly version: number
  /** The films on its screen (IMDb ids), in order. */
  readonly films: ReadonlyArray<string>
  /** What left the version before it, in order. */
  readonly dropped: ReadonlyArray<BillboardDropped>
}

/** One line of "Por que cada um vai gostar". */
export interface BillboardLine {
  /** The Presentes (slugs) whose strongest Evidence it is. */
  readonly people: ReadonlyArray<string>
  /** The Força, only when `installedApp` asks for it: no other answer has
   * it (#3829). */
  readonly strength?: Strength
  readonly text: string
  readonly source: string | null
  /** It weighs against the film, as a Já visto does (#272): the Cartaz
   * says so, never drawing it as a reason to like it. */
  readonly against: boolean
  /** The Evidências of one elo, when the line groups them (#1535): "ver de
   * onde vem", each with its Fonte. */
  readonly details?: ReadonlyArray<LinkDetail>
}

/** One of a Presente's reasons (#3826), a whole sentence: to her when she
 * looks, else to go under her name. */
export interface BillboardReason {
  readonly text: string
  readonly against: boolean
  /** How much it counts for the film, always positive. */
  readonly weight: number
  /** Null when it joins several Evidências: each has its own. */
  readonly source: string | null
  readonly details: ReadonlyArray<ReasonDetail>
  /** Null with none, and in a Session from before the pictures (#4527). */
  readonly picture: ReasonPicture | null
}

/** A Presente's reasons on a film, with nobody else's numbers. */
export interface BillboardReasons {
  readonly person: string
  /** The one through the film's Motivo first, since the section's title says
   * it, then the one that counts most. */
  readonly reasons: ReadonlyArray<BillboardReason>
}

/** A Presente's Nota prevista [predicted rating] of a film (#174), as the
 * version recorded it. */
export interface BillboardPrediction {
  readonly person: string
  /** 1 to 10, the scale of the Cartaz's Já vi. */
  readonly value: number
  /** "8,3". */
  readonly text: string
  /** How many taste neighbours back it; absent when the version did not
   * store it. */
  readonly raters?: number
  /** How sure it is, 0 to 1, from the raters and their deviation the
   * version stored (#1702); absent when it did not store them. */
  readonly confidence?: number
}

/** A Presente on the chosen film of a Session with Feedback (#264): the
 * Nota prevista the version stored beside her Reação. She has at least
 * one of the two. */
export interface BillboardReaction {
  readonly person: string
  /** The stored Nota prevista, "8,3"; null when the version had none. */
  readonly predicted: string | null
  /** Her Nota on the 1 to 10 scale of the Já vi, "6"; null without one. */
  readonly rating: string | null
  /** Her Relato; null without one. */
  readonly reaction: ReportLevel | null
  /** What she said of it in the Feedback (#272); null without one. */
  readonly comment: string | null
}

/** The chosen film of a Session with Feedback when no card shows it: it
 * was outside the Recomendação, or left out of the films shown. */
export interface BillboardChosen extends SecondTitle {
  readonly id: string
  readonly title: string
  readonly year: number | null
  /** As on a card's `reactions`. */
  readonly reactions: ReadonlyArray<BillboardReaction>
  /** As on a card's `details`. */
  readonly details: FilmDetails
}

export interface BillboardFilm extends SecondTitle {
  /** On the screen, from 1. */
  readonly position: number
  readonly id: string
  /** The Portuguese title, else the Catalog's. */
  readonly title: string
  /** The Catalog's title when the Portuguese one differs. */
  readonly originalTitle: string | null
  /** Came in with this version (a regenerate). */
  readonly new: boolean
  /** The Aposta [bet] of this version (#178). */
  readonly bet: boolean
  /** The Histórico de apostas required a higher Nota prevista. */
  readonly cautiousBet?: true
  readonly cautiousBetReason?: string
  /** The TMDB poster at w500, or null. */
  readonly poster: string | null
  readonly imdbUrl: string
  /** The official trailer on YouTube (pt-BR, else English); absent with
   * none. */
  readonly trailer?: string
  /** Where to watch it in Brazil (#478); absent when TMDB did not answer
   * or does not know the film. */
  readonly watchProviders?: WatchProviders
  readonly imdbRating: number | null
  /** "7,5", or null. */
  readonly imdbRatingText: string | null
  /** "2 mil", "1,2 mi", "870". */
  readonly votesText: string
  /** The chips: year, duration and genres in Portuguese; a show's
   * runtime is in `show` instead. */
  readonly chips: ReadonlyArray<string>
  /** Only on a Série de TV (#512): "série · 3 temporadas · episódios de
   * ~45 min"; an anime's starts with "anime". */
  readonly show?: string
  /** Only on an anime (#3188), a film or a Série de TV. */
  readonly anime?: true
  /** The awards and nominations saved with a version from before #4017. */
  readonly awards?: ReadonlyArray<string>
  /** The curated lists saved with a version from before #3823: "na
   * Criterion Collection", "na competição de Cannes" (#411). */
  readonly curatedLists?: ReadonlyArray<string>
  /** The critics' score saved with the version: "93% no Rotten
   * Tomatoes". */
  readonly critics?: ReadonlyArray<string>
  /** "indicado por Teo" (#506), saved with the version. */
  readonly nomination?: string
  /** "na lista da Casa (Iara pôs)" (#502), saved with the version. */
  readonly householdList?: string
  /** "na coleção da Casa" (#656): Só o que temos let it in from the Casa's
   * Coleção; saved with the version. */
  readonly collection?: string
  /** In a Session with a child: the rating that let it in and where it
   * came from (#1094), read from the film's line in the body. */
  readonly childRating?: ChildRating
  /** A film the Falta let in by relaxing a Restrição (#358), what puts it
   * outside the request (#1229): "de 1951", "não é parecido com X".
   * Absent on a film that passed every Restrição. */
  readonly outsideRequest?: string
  /** The first sentence of TMDB's pt-BR overview, else of its English
   * one; null with neither. */
  readonly synopsis: string | null
  /** "en" when the synopsis is the English overview; absent in pt-BR. */
  readonly synopsisLanguage?: 'en'
  /** Each Presente's reasons (#3826), in the Presentes' order; who has none
   * is left out. Absent in a Session from before them, which shows `lines`. */
  readonly reasons?: ReadonlyArray<BillboardReasons>
  /** The strongest Evidence of each Presente with a Fato, the strongest
   * lines first. */
  readonly lines: ReadonlyArray<BillboardLine>
  /** Of `lines`, the place of the one a row shows (#2957): the strongest
   * for the film, its own before one that every film beside it has, and one
   * against it only when there is no other. Absent without lines. */
  readonly rowLine?: {
    /** Beside the films of its section, as the site lists them. */
    readonly section: number
    /** Beside every film of the list, as the app does. */
    readonly list: number
  }
  /** The Presentes with no Fato about it, in order. */
  readonly withoutFact: ReadonlyArray<string>
  /** The Presentes the engine knows saw it (a Já visto), in order: the
   * case is stamped JÁ VI for them (#272). */
  readonly seen: ReadonlyArray<string>
  /** "motivo para 1 dos 2": the Presentes with a Fato about the film. */
  readonly coverage: string
  /** The Presentes with a Nota prevista, in order; a Presente with none is
   * left out, never guessed. */
  readonly predictedRatings: ReadonlyArray<BillboardPrediction>
  /** Only on the chosen film of a Session with Feedback, in the
   * Presentes' order: a Presente with neither is left out. */
  readonly reactions?: ReadonlyArray<BillboardReaction>
  /** The film's Ficha técnica (#572), read with the Cartaz, never saved
   * in the Session. */
  readonly details: FilmDetails
  /** The stars and comments the Dono gave it in any version of the
   * Session (#272): they stay in sight after a redo and once the Session
   * is closed. Absent with none. */
  readonly notes?: BillboardNotes
}

/** A film's stars (the last given) and its comments, oldest first. */
export interface BillboardNotes {
  readonly stars: number | null
  readonly comments: ReadonlyArray<string>
}

/** Hoje é este (#398): tonight's film of an open Session, the one a Dono
 * confirmed or the suggestion, the first film of the group order. */
export interface BillboardTonight extends SecondTitle {
  readonly film: string
  /** The Portuguese title when the film has a card, else the screen's. */
  readonly title: string
  /** Its Motivo, as the title of its section ("Porque você e Iara gostam
   * de Rui Tavares", "Aposta"), naming only whoever looks with `viewers`;
   * null in "Outras escolhas" or in a Session from before #183. */
  readonly reason: string | null
  /** A Dono confirmed it: the Votos are closed. */
  readonly confirmed: boolean
  /** The Presentes (slugs) who have sent no Votos yet. Empty: everyone
   * voted, and the suggestion shows by itself; otherwise only a Dono who
   * asks for it sees it. */
  readonly waiting: ReadonlyArray<string>
  /** Todos toparam (#647): the films every Presente sent a yes to, in the
   * group order; they show at once. Empty once confirmed. */
  readonly allYes: ReadonlyArray<string>
  /** The Votos' match confirmed it (#1511): "Deu match". */
  readonly match?: true
  /** Where to watch it in Brazil, its card's (#482); absent without a
   * card or where the card has none. */
  readonly watchProviders?: WatchProviders
}

/** A run of neighbouring films with the same Motivo, under its title. */
export interface BillboardSection {
  /** `bet`: the Aposta; `other`: films with no Motivo for them. */
  readonly kind: ReasonKind | 'bet' | 'other'
  /** "Porque você e Iara gostam de Rui Tavares", "Aposta". */
  readonly title: string
  /** A section above, not next to it, has the same Motivo. */
  readonly again: boolean
  /** The films (IMDb ids), in screen order. */
  readonly films: ReadonlyArray<string>
}

export interface Billboard {
  readonly session: string
  /** The version the Cartaz shows: what `#cartaz <id> v<n>` carries. */
  readonly version: number
  /** "Recomendação de 2026-11-20". */
  readonly title: string
  /** The Presentes, in order. */
  readonly attendees: ReadonlyArray<BillboardPerson>
  readonly request: BillboardRequest
  /** What left the previous version (`dropped`), in order. */
  readonly dropped: ReadonlyArray<BillboardDropped>
  /** The earlier versions, oldest first, while the Session is open: what
   * the Cartaz counts in "Refeito" since the version the Dono replied to,
   * when other replies came in between (#1092). Absent on a first
   * version. */
  readonly earlier?: ReadonlyArray<BillboardEarlier>
  /** The strip at the top when the version came up short or was relaxed
   * (#357): "Acabaram os parecidos com Home Alone; entraram 3 de antes de
   * 1990". Absent with a full list. */
  readonly shortfall?: string
  /** The version's Recomendação warnings, each once (#550): a Veto the
   * request lifted, a Clima outside the vocabulary, a source without its
   * key. The Cartaz says them under the Falta while the Session is open.
   * Absent without any. */
  readonly warnings?: ReadonlyArray<string>
  /** What the tag Restrições took out of the top, by Restrição (#538), for
   * "Trazer de volta"; only while the Session is open and something was. */
  readonly removed?: ReadonlyArray<BillboardRemoved>
  readonly films: ReadonlyArray<BillboardFilm>
  /** The films by Motivo, in order: every film in one section. None in a
   * Session from before #183. */
  readonly sections: ReadonlyArray<BillboardSection>
  /** The Climas the version asked, as the vocabulary names them. */
  readonly moods: ReadonlyArray<string>
  /** Every Clima of the vocabulary, in its order: the Cartaz's chips. */
  readonly moodChoices: ReadonlyArray<string>
  /** The Painel the version asked, its steps off the default (#495). */
  readonly panel: Panel
  /** Every slider of the Painel, in its order: the Cartaz's panel. */
  readonly panelSliders: ReadonlyArray<PanelSlider>
  /** The Session is still open: it can take a reply. */
  readonly open: boolean
  /** Only when the Session has Feedback and its chosen film has no card. */
  readonly chosen?: BillboardChosen
  /** Only while the Session is open, once a Presente voted or a Dono
   * confirmed tonight's film (#398). */
  readonly tonight?: BillboardTonight
  /** Only on a Session of Séries de TV, whose Cartaz says série where a
   * film Session says filme (#804). */
  readonly kind?: 'show'
  /** Only on a Session that asked for anime (#3190), of either kind. */
  readonly anime?: true
  /** The Casa the Session is of (#489), by slug: the Cartaz puts a film on
   * its Lista (#502). */
  readonly household?: string
  /** Nada agradou? (#549): only when the two versions before this one had
   * every film Trocado or Já vi; the Cartaz asks for a new request above
   * the list, with the Programas' names as chips beside the Climas. */
  readonly askRequest?: BillboardAskRequest
}

export interface BillboardAskRequest {
  /** Every Programa of `presets.toml`, in its order. */
  readonly presets: ReadonlyArray<string>
}

export interface BillboardRequestInput {
  readonly session: string
  /** Only these films of the Recomendação, in this order; recorded as the
   * Session's `shown` when it is open. */
  readonly shown?: ReadonlyArray<string>
  /** Only these Presentes' Evidence, Nota prevista and Já visto on each
   * film, in the Session's order; absent, everyone's (#377). The group
   * swipe shows a Presente only her own. */
  readonly viewers?: ReadonlyArray<string>
  /** Each line's `strength` too, for the installed apps that draw it. */
  readonly installedApp?: boolean
}

/** `cartaz`: the model, how many films it has and the warnings. */
export interface BillboardResult {
  readonly session: string
  readonly films: number
  readonly warnings: ReadonlyArray<string>
  readonly billboard: Billboard
}

// What Detalhes says, in order (#3760, spec #3758): the film, then what plays
// as the short card of a Fonte (source-card.ts), then "Dados técnicos", which
// starts closed. The site draws these sections as they come;
// details-panel-golden.json holds the examples, for the Android port too.

import { languageInWords } from './language-flags.ts'
import {
  listedLanguages,
  sourceCard,
  type Listener,
  type SourceCard,
} from './source-card.ts'
import {
  providerLabel,
  sourceNumber,
  type SourceDetail,
} from './source-details.ts'
import type { LeftSource } from './playback-recovery.ts'
import { starsLabel } from './stars.ts'
import { delayLabel } from './subtitle-delay.ts'

export type AgeRating = 'L' | '10' | '12' | '14' | '16' | '18'
type Named = readonly { name: string }[]

export type DetailsFilm = {
  title: string
  /** `T1E2 · A volta`. */
  episode?: string
  year?: number | null
  duration?: string | null
  genres?: readonly string[]
  ageRating?: AgeRating | null
  synopsis?: string | null
  /** Her Nota, else her Nota prevista, from 1 to 10. */
  score?: { predicted: boolean; text: string } | null
  imdbRating?: number | null
  directors?: Named
  /** The top-billed first. */
  cast?: Named
}

export type NowPlaying = {
  /** What is known of the source; nothing is of her own file or link. */
  detail?: SourceDetail
  listener?: Listener
  /** Not a source of the list: her own file or link, or a download. */
  own?: 'file' | 'link' | 'download'
  /** Why the play left by itself the source this one took the place of. */
  previous?: LeftSource
  /** The audio track in play, by its technical name (`audioTrackLabel`). */
  track?: string
  /** None: the subtitles are off. The delay is in ms. */
  subtitle?: { label: string; note?: string; delay?: number }
}

export type FilmLine =
  | { is: 'title' | 'episode' | 'synopsis'; text: string }
  | { is: 'facts'; text: string; ageRating?: AgeRating }
  | { is: 'ratings'; ratings: { text: string; predicted?: true }[] }
  | { is: 'people'; label: string; text: string }

export type TechnicalFact = { label: string; value: string; notes: string[] }

export type DetailsSection =
  | { is: 'film'; lines: FilmLine[] }
  | { is: 'playing'; title: string; card: SourceCard }
  | { is: 'technical'; title: string; facts: TechnicalFact[] }

const AND = new Intl.ListFormat('pt-BR', { type: 'conjunction' })
const CAST = 5

const present = <T>(value: T | '' | 0 | false | null | undefined): value is T =>
  Boolean(value)

function ratingsOf({ score, imdbRating }: DetailsFilm) {
  const imdb = imdbRating?.toLocaleString('pt-BR', {
    minimumFractionDigits: 1,
    maximumFractionDigits: 1,
  })
  return [
    score && {
      text:
        (score.predicted ? 'Nota prevista: ' : 'Sua nota: ') +
        starsLabel(Number(score.text.replace(',', '.'))),
      ...(score.predicted && { predicted: true as const }),
    },
    imdb && { text: 'IMDb ' + imdb },
  ].filter(present)
}

function people(label: string, named: Named = []): FilmLine | undefined {
  const text = named.map(({ name }) => name).join(', ')
  return text ? { is: 'people', label, text } : undefined
}

function filmLines(film: DetailsFilm): FilmLine[] {
  const { title, episode, synopsis } = film
  const ageRating = film.ageRating ?? undefined
  const facts = [film.year, film.duration, ...(film.genres ?? [])]
    .filter(present)
    .join(' · ')
  const ratings = ratingsOf(film)
  const lines: (FilmLine | false | '' | null | undefined)[] = [
    { is: 'title', text: title },
    episode && { is: 'episode', text: episode },
    (facts || ageRating) && { is: 'facts', text: facts, ageRating },
    synopsis && { is: 'synopsis', text: synopsis },
    ratings.length > 0 && { is: 'ratings', ratings },
    people('Direção', film.directors),
    people('Elenco', film.cast?.slice(0, CAST)),
  ]
  return lines.filter(present)
}

const NOBODY: Listener = { languages: [] }

function cardOf({ detail, listener = NOBODY, own }: NowPlaying): SourceCard {
  if (own === 'file' || own === 'link' || !detail) {
    const quality = own === 'link' ? 'Seu link' : 'Seu arquivo'
    return { quality, languages: [], notes: [], spoken: quality }
  }
  return sourceCard(
    detail,
    listener,
    own === 'download' ? ['baixado neste aparelho'] : [],
  )
}

/** Every language of the source, in the card's order. */
function everyLanguage(detail: SourceDetail, listener: Listener) {
  const names = AND.format(
    listedLanguages(detail, listener).map(languageInWords),
  )
  if (!names) return undefined
  if (detail.assumedAudio) return 'Talvez ' + names
  return names.charAt(0).toLocaleUpperCase('pt-BR') + names.slice(1)
}

const IN_PLACE_OF: Record<LeftSource, string> = {
  unopened: 'no lugar de uma fonte que não abriu',
  stopped: 'no lugar de uma fonte que parou de carregar',
  slow: 'no lugar de uma fonte lenta',
}

function technicalFacts(playing: NowPlaying): TechnicalFact[] {
  const { detail, listener = NOBODY, own, previous, track, subtitle } = playing
  const fact = (
    label: string,
    value: string | undefined,
    ...notes: (string | false | undefined)[]
  ) => value && { label, value, notes: notes.filter(present) }
  return [
    fact(
      'Fonte',
      own || !detail ? undefined : sourceNumber(detail.next),
      previous && IN_PLACE_OF[previous],
    ),
    ...(detail
      ? [
          fact('Arquivo', detail.release),
          fact('Add-ons', providerLabel(detail)),
          fact(
            'Vídeo',
            [detail.codec, ...(detail.hdr ?? [])].filter(present).join(' · '),
          ),
          fact('Idiomas', everyLanguage(detail, listener)),
        ]
      : []),
    fact('Voz', track),
    fact(
      'Legenda',
      subtitle?.label ?? 'Sem legendas',
      subtitle?.note,
      subtitle?.delay ? 'Atraso de ' + delayLabel(subtitle.delay) : undefined,
    ),
  ].filter(present)
}

/** The panel's sections. Without `playing`, as while the title opens, only
 * the film. */
export function detailsPanel({
  film,
  playing,
}: {
  film?: DetailsFilm
  playing?: NowPlaying
}): DetailsSection[] {
  const sections: DetailsSection[] = []
  if (film) sections.push({ is: 'film', lines: filmLines(film) })
  if (playing)
    sections.push(
      { is: 'playing', title: 'Em reprodução', card: cardOf(playing) },
      {
        is: 'technical',
        title: 'Dados técnicos',
        facts: technicalFacts(playing),
      },
    )
  return sections
}

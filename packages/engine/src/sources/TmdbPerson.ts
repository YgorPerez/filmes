// A name's photo and short summary from TMDB (#1536): the person found by
// her IMDb id (nm...) or her Wikidata id through /find, then /person/<id>.
// Nothing here is a Fato nor touches the Recomendação; TMDB is credited on
// `/creditos` and in the page's `attributions`.

import { pyStrip } from '../compat/index.ts'
import { field, jsonText, list, truthy } from './json.ts'

const PHOTOS = 'https://image.tmdb.org/t/p/w185'

/** The longest summary the page shows, in letters. */
const SUMMARY_MAX = 400

export interface TmdbPerson {
  /** The profile photo at w185; null with none. */
  readonly photo: string | null
  /** "1960-03-12"; null when TMDB does not know it. */
  readonly birthday: string | null
  /** "Lisboa, Portugal", as TMDB writes it; null with none. */
  readonly placeOfBirth: string | null
  /** The first lines of the biography, in pt-BR when TMDB has one,
   * otherwise in English; null with neither. */
  readonly biography: {
    readonly text: string
    readonly language: 'pt' | 'en'
  } | null
}

/** The TMDB id of the first person a /find answered; undefined with none. */
export const foundPersonId = (body: unknown): string | undefined => {
  const [person] = list(field(body, 'person_results'))
  const id = field(person, 'id')
  return truthy(id) && /^[0-9]+$/.test(String(id)) ? String(id) : undefined
}

const DATE = /^\d{4}-\d{2}-\d{2}$/

/** The biography's first paragraph, cut at a sentence (or a word) when it
 * runs past `SUMMARY_MAX`; null when it is empty. */
export const firstLines = (biography: string): string | null => {
  const paragraph = biography
    .split(/\n+/)
    .map((p) => pyStrip(p))
    .find((p) => p !== '')
  if (paragraph === undefined) return null
  if (paragraph.length <= SUMMARY_MAX) return paragraph
  const head = paragraph.slice(0, SUMMARY_MAX)
  const sentence = head.lastIndexOf('. ')
  if (sentence > SUMMARY_MAX / 3) return head.slice(0, sentence + 1)
  const word = head.lastIndexOf(' ')
  return `${head.slice(0, word > 0 ? word : SUMMARY_MAX)}…`
}

/** The person of a /person answer in pt-BR, with the English biography
 * when the pt-BR one is empty. */
export const personOf = (pt: unknown, en: unknown): TmdbPerson => {
  const birthday = jsonText(field(pt, 'birthday'))
  const place = pyStrip(jsonText(field(pt, 'place_of_birth')))
  const ptBio = firstLines(jsonText(field(pt, 'biography')))
  const enBio =
    ptBio === null ? firstLines(jsonText(field(en, 'biography'))) : null
  const photo = field(pt, 'profile_path')
  return {
    photo: truthy(photo) ? `${PHOTOS}${String(photo)}` : null,
    birthday: DATE.test(birthday) ? birthday : null,
    placeOfBirth: place === '' ? null : place,
    biography:
      ptBio !== null
        ? { text: ptBio, language: 'pt' }
        : enBio !== null
          ? { text: enBio, language: 'en' }
          : null,
  }
}

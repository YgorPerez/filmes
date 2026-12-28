// An Episódio's synopsis in Portuguese (#4419), on the site, the phone and the TV: the one in English is translated on
// her device, by itself when the language is already there and she has its card before her. The name never is.
import { episodeSynopsis, type EpisodeDetails } from './episode-marks'
import { translatedText } from './review-translation'
import { TITLE_PAGE } from './title-page'
import {
  useTranslated,
  type BrowserTranslator,
  type TranslationPlace,
} from './use-translation'

const { make, making, download, failed } = TITLE_PAGE.outside.translation
const TURNS = { make, original: 'Ver original', again: 'Ver tradução' }
const SAID = { making, failed, made: undefined }

export function useEpisodeSynopsis(
  item: EpisodeDetails,
  {
    names,
    translator,
    place,
    seen,
  }: {
    /** The show's: a translation leaves them. */
    names: readonly string[]
    translator: BrowserTranslator | null
    place: TranslationPlace<string>
    /** The card is on her screen. */
    seen: boolean
  },
) {
  const { synopsis = '', synopsisLanguage } = item
  const foreign = !!synopsis && synopsisLanguage === 'en'
  const now = useTranslated({
    source: synopsis,
    language: 'en',
    work: (translate) => translatedText(synopsis, names, translate),
    translator,
    place,
    automatic: true,
    active: foreign && seen,
  })
  const { turn, said, press, stuck } = now
  const shown = episodeSynopsis(item, place[0])
  return {
    ...shown,
    /** What the card's one button does with it. Making it is offered only with
     * the details open. */
    action:
      foreign && turn
        ? {
            words: TURNS[turn],
            makes: turn === 'make',
            busy: said === 'making',
            press,
          }
        : undefined,
    /** With the details open: how a press goes, or what it may take. */
    notice: !foreign
      ? undefined
      : said
        ? SAID[said]
        : now.download
          ? download
          : undefined,
    /** It stays in English unless she takes it to another app. */
    stuck: foreign && stuck,
  }
}

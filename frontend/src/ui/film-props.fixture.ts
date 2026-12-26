import type { FilmPlayerProps } from '@filmes/finder/web-player'
// The player loads at the first film. On a busy machine that took longer than a
// query waits (#3889), so its tests load it before they start.
import './finder-player'

/** What the player of a film gets, for its tests. */
export const film: FilmPlayerProps = {
  household: 'home',
  person: 'bruno',
  film: 'tt9000101',
  position: 0,
  profile: {
    preferredAudioLanguage: 'pt-BR',
    fallbackAudioLanguage: 'en',
    subtitleLanguage: 'pt-BR',
    subtitleFallbacks: [],
    autoplay: true,
    autoSkip: false,
    maxResolution: 1080,
    subtitlesOnlyWhenAudioDiffers: true,
    subtitleSize: 'medium',
    subtitleStyle: 'white',
    subtitleAutosync: true,
    subtitleEdge: 'outline',
    subtitleBackground: 0,
    subtitleFont: 'sans',
    subtitlePosition: 'bottom',
  },
}

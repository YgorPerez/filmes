import type { AudioProfileInput } from './form-fields'

// What Reprodução's form says of her profile: the server saves it, and the page draws it while the save has no answer.

/** The Aparência da legenda of the form, a JSON of its fields, which the
 * engine checks; anything else in its place is no look, and the engine refuses
 * the save. */
function lookSent(look: string | undefined): object {
  if (look === undefined) return {}
  try {
    const sent: unknown = JSON.parse(look)
    if (typeof sent === 'object' && sent !== null) return sent
  } catch {
    // Not the page's own form: said to her as an invalid choice.
  }
  return { subtitleColor: '' }
}

/** The profile Reprodução's form sends: every field of the page. The theme
 * is not one of them, and the engine keeps hers. */
export function playbackChoices(data: AudioProfileInput) {
  const {
    person: _,
    autoplay,
    autoSkip,
    hideSpoilers,
    maxResolution,
    subtitlesOnlyWhenAudioDiffers,
    subtitleAutosync,
    look,
    audioLanguages,
    onlyAudioLanguages,
    onlySubtitleLanguages,
    ...choices
  } = data
  return {
    ...lookSent(look),
    ...choices,
    // A page open since before the lists sends only its pair (#3937), and the
    // engine keeps the rest.
    ...(audioLanguages.length > 0 && {
      audioLanguages,
      onlyAudioLanguages: onlyAudioLanguages === 'sim',
      onlySubtitleLanguages: onlySubtitleLanguages === 'sim',
    }),
    autoplay: autoplay === 'sim',
    autoSkip: autoSkip === 'sim',
    hideSpoilers: hideSpoilers === 'sim',
    maxResolution:
      maxResolution === undefined ? undefined : Number(maxResolution),
    subtitlesOnlyWhenAudioDiffers: subtitlesOnlyWhenAudioDiffers === 'sim',
    subtitleAutosync: subtitleAutosync === 'sim',
  }
}

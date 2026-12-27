// Reprodução on the phone and the TV (#2961): the site's groups, in its
// order (`audio-profile-page.tsx`).
import { type ReactNode, useEffect, useEffectEvent, useState } from 'react'
import { View } from 'react-native'
import { CaptionLook } from './caption-look'
import { LanguageOrder } from './language-order'
import { audioList, subtitleList } from './language-lists'
import { SectionTitle } from './page-parts'
import { appearanceOf } from './subtitle-appearance'
import {
  ANIME_AUDIO,
  PLAYBACK_LABELS,
  LANGUAGES,
  PLAYBACK_QUALITIES,
  PREFERRED_AUDIO,
  playbackToSave,
  type PlaybackPreferences,
} from './settings'
import { ChoiceField, PreferenceSwitch } from './settings-screens'

type Update = (patch: Partial<PlaybackPreferences>, moving?: boolean) => void

/** A slider's value is saved once it rests this long: the server takes 60
 * writes a minute of each Pessoa (#3944). */
const REST_MS = 400

/** Saves at once, or the last of what keeps `moving` when it rests or the page
 * closes. `waiting`: one is still to be saved. */
function useRestedSave(save: (profile: PlaybackPreferences) => void) {
  const [waiting, wait] = useState<PlaybackPreferences>()
  const flush = useEffectEvent(() => {
    if (waiting) save(waiting)
  })
  useEffect(() => {
    if (!waiting) return
    const timer = setTimeout(() => {
      flush()
      wait(undefined)
    }, REST_MS)
    return () => clearTimeout(timer)
  }, [waiting])
  useEffect(() => () => flush(), [])
  return {
    waiting: !!waiting,
    send: (profile: PlaybackPreferences, moving = false) => {
      wait(moving ? profile : undefined)
      if (!moving) save(profile)
    },
  }
}

const QUALITIES = PLAYBACK_QUALITIES.map(
  ({ value, label: text }) => [value, text] as const,
)

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <View className="gap-2">
      <SectionTitle>{title}</SectionTitle>
      {children}
    </View>
  )
}

export function PlaybackSettings({
  person,
  playback: saved,
  television,
  save,
}: {
  person: string
  playback: PlaybackPreferences
  television: boolean
  save: (command: {
    action: 'playback'
    person: string
    profile: ReturnType<typeof playbackToSave>
  }) => void
}) {
  // What she chose shows at once (#3369), until the Conta answers with what
  // it keeps: the same, or what stood before when the save failed.
  const [answer, setAnswer] = useState(saved)
  const [playback, setPlayback] = useState(saved)
  const { waiting, send } = useRestedSave((profile) =>
    save({ action: 'playback', person, profile: playbackToSave(profile) }),
  )
  if (answer !== saved) {
    setAnswer(saved)
    // An answer to what came before does not move a slider back.
    if (!waiting) setPlayback(saved)
  }
  const update: Update = (patch, moving) => {
    const profile = { ...playback, ...patch }
    setPlayback(profile)
    send(profile, moving)
  }
  return (
    <View className="gap-section">
      <Group title="Áudio">
        <LanguageOrder
          title={PLAYBACK_LABELS.audioLanguages}
          add={PLAYBACK_LABELS.addAudioLanguage}
          options={PREFERRED_AUDIO}
          list={audioList(playback)}
          change={(audioLanguages) => update({ audioLanguages })}
        />
        <PreferenceSwitch
          title={PLAYBACK_LABELS.onlyAudioLanguages}
          on={playback.onlyAudioLanguages ?? false}
          toggle={() =>
            update({ onlyAudioLanguages: !playback.onlyAudioLanguages })
          }
        />
        <ChoiceField
          title={PLAYBACK_LABELS.animeAudio}
          options={ANIME_AUDIO}
          value={playback.animeAudio ?? 'default'}
          choose={(animeAudio) => update({ animeAudio })}
        />
      </Group>
      <Group title="Legendas">
        <LanguageOrder
          title={PLAYBACK_LABELS.subtitleLanguages}
          add={PLAYBACK_LABELS.addSubtitleLanguage}
          options={LANGUAGES}
          list={subtitleList(playback)}
          change={([subtitleLanguage = '', ...subtitleFallbacks]) =>
            update({ subtitleLanguage, subtitleFallbacks })
          }
        />
        <PreferenceSwitch
          title={PLAYBACK_LABELS.onlySubtitleLanguages}
          on={playback.onlySubtitleLanguages ?? false}
          toggle={() =>
            update({ onlySubtitleLanguages: !playback.onlySubtitleLanguages })
          }
        />
        <PreferenceSwitch
          title={PLAYBACK_LABELS.subtitlesOnlyWhenAudioDiffers}
          on={playback.subtitlesOnlyWhenAudioDiffers}
          toggle={() =>
            update({
              subtitlesOnlyWhenAudioDiffers:
                !playback.subtitlesOnlyWhenAudioDiffers,
            })
          }
        />
        <PreferenceSwitch
          title={PLAYBACK_LABELS.subtitleAutosync}
          on={playback.subtitleAutosync}
          toggle={() =>
            update({ subtitleAutosync: !playback.subtitleAutosync })
          }
        />
      </Group>
      <Group title="Aparência da legenda">
        <CaptionLook
          look={appearanceOf(playback)}
          television={television}
          update={update}
        />
      </Group>
      <Group title="Vídeo">
        <ChoiceField
          title="Qualidade"
          options={QUALITIES}
          value={String(playback.maxResolution)}
          choose={(value) => update({ maxResolution: Number(value) })}
        />
      </Group>
      <Group title="Episódios">
        <PreferenceSwitch
          title={PLAYBACK_LABELS.autoplay}
          on={playback.autoplay}
          toggle={() => update({ autoplay: !playback.autoplay })}
        />
        <PreferenceSwitch
          title={PLAYBACK_LABELS.hideSpoilers}
          on={!!playback.hideSpoilers}
          toggle={() => update({ hideSpoilers: !playback.hideSpoilers })}
        />
      </Group>
    </View>
  )
}

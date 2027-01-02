import { useEffect } from 'react'
import { useRouter } from '@tanstack/react-router'
import type { PlaybackProfile, PlaybackProfileJson } from '@filmes/engine'
import { audioList, subtitleList } from '@filmes/finder/language-lists'
import {
  ANIME_AUDIO,
  PLAYBACK_LABELS,
  LANGUAGES,
  PREFERRED_AUDIO,
  PLAYBACK_QUALITIES,
  myProfilePathOf,
} from '@filmes/finder/settings'
import { FoldRow } from './ds/fold-row'
import { Halves } from './ds/halves'
import { Panel } from './ds/panel'
import {
  BrowserQuality,
  BrowserStorage,
  PlaybackDiagnostic,
} from './finder-settings'
import { PreferenceSelect, PreferencesForm } from './preferences-form'
import { SettingsScreen } from './settings-head'
import { Checkbox } from './shadcn/checkbox'
import { SubtitleAppearanceFields } from './subtitle-appearance-fields'
import { LanguageList } from './language-list'

const QUALITIES = PLAYBACK_QUALITIES.map(
  ({ value, label }) => [value, label] as const,
)

/** A link from before #2961 to her Avatar or her PIN on this page goes on
 * to Editar perfil. Only the browser sees the `#`. */
function useMovedParts(person: string | undefined) {
  const router = useRouter()
  useEffect(() => {
    const { hash } = window.location
    if (hash === '#pin' || hash === '#avatar')
      void router.navigate({
        href: myProfilePathOf(person) + hash,
        replace: true,
      })
  }, [person, router])
}

/** `/reproducao`: how a Pessoa hears, reads and sees what she plays (#2961).
 * On her own page, also what this browser keeps for itself. */
export function PlaybackSettings({
  profile,
  other,
}: {
  profile: PlaybackProfileJson | null
  other: boolean
}) {
  useMovedParts(other ? profile?.person : undefined)
  return (
    <SettingsScreen title="Reprodução" profile={profile} other={other}>
      {({ person, profile: values }, title) => (
        <>
          <PreferencesForm key={person} person={person} label={title}>
            {(changed, failure) => (
              <Halves
                className="gap-section"
                left={
                  <>
                    <AudioSection values={values} changed={changed} />
                    <SubtitleSection values={values} changed={changed} />
                  </>
                }
                right={
                  <>
                    <Panel
                      id="aparencia-da-legenda"
                      title="Aparência da legenda"
                    >
                      <SubtitleAppearanceFields
                        initial={values}
                        changed={changed}
                        failure={failure}
                      />
                    </Panel>
                    <VideoSection values={values} other={other} />
                    <EpisodeSection values={values} />
                  </>
                }
              />
            )}
          </PreferencesForm>
          {!other && <PlaybackDiagnostic key={person} person={person} />}
          {!other && (
            <FoldRow id="cache" summary="Cache deste navegador">
              <BrowserStorage />
            </FoldRow>
          )}
        </>
      )}
    </SettingsScreen>
  )
}

function VideoSection({
  values,
  other,
}: {
  values: PlaybackProfile
  other: boolean
}) {
  return (
    <Panel
      id="video"
      title="Vídeo"
      lead="Em Auto, vale a qualidade máxima de cada aparelho."
    >
      <PreferenceSelect
        name="qualidade"
        label="Qualidade"
        options={QUALITIES}
        defaultValue={String(values.maxResolution)}
      />
      {!other && <BrowserQuality />}
    </Panel>
  )
}

/** A yes or no of the form, posted as `sim`, its words at the right. A tap on
 * it does not wait for a second one: the Owner gave up the double-tap zoom
 * here, and only here (#4814). */
function CheckField({
  name,
  checked,
  children,
}: {
  name: string
  checked: boolean
  children: string
}) {
  return (
    <label className="flex min-h-control cursor-pointer touch-manipulation items-center gap-3 text-body-m text-fg">
      <Checkbox
        name={name}
        value="sim"
        defaultChecked={checked}
        className="touch-manipulation"
      />
      <span>{children}</span>
    </label>
  )
}

function EpisodeSection({ values }: { values: PlaybackProfile }) {
  return (
    <Panel
      id="episodios"
      title="Episódios"
      lead="Antes do próximo episódio, você tem 10 segundos para cancelar."
    >
      <CheckField name="reproducao-automatica" checked={values.autoplay}>
        {PLAYBACK_LABELS.autoplay}
      </CheckField>
      <CheckField name="pular-aberturas" checked={values.autoSkip}>
        {PLAYBACK_LABELS.autoSkip}
      </CheckField>
      <CheckField name="ocultar-spoilers" checked={!!values.hideSpoilers}>
        {PLAYBACK_LABELS.hideSpoilers}
      </CheckField>
    </Panel>
  )
}

function AudioSection({
  values,
  changed,
}: {
  values: PlaybackProfile
  changed: () => void
}) {
  return (
    <Panel
      id="audio"
      title="Áudio"
      lead="O Finder procura primeiro o idioma do topo da lista."
    >
      <LanguageList
        title={PLAYBACK_LABELS.audioLanguages}
        add={PLAYBACK_LABELS.addAudioLanguage}
        options={PREFERRED_AUDIO}
        fields={['audio-idiomas', 'audio-idiomas']}
        initial={audioList(values)}
        onReorder={changed}
      />
      <CheckField name="audio-so-estes" checked={values.onlyAudioLanguages}>
        {PLAYBACK_LABELS.onlyAudioLanguages}
      </CheckField>
      <PreferenceSelect
        name="audio-animes"
        label={PLAYBACK_LABELS.animeAudio}
        options={ANIME_AUDIO}
        defaultValue={values.animeAudio ?? 'default'}
      />
    </Panel>
  )
}

function SubtitleSection({
  values,
  changed,
}: {
  values: PlaybackProfile
  changed: () => void
}) {
  return (
    <Panel
      id="legendas"
      title="Legendas"
      lead="O primeiro idioma disponível começa sozinho."
    >
      <LanguageList
        title={PLAYBACK_LABELS.subtitleLanguages}
        add={PLAYBACK_LABELS.addSubtitleLanguage}
        options={LANGUAGES}
        fields={['legenda-idioma', 'legenda-outros-idiomas']}
        initial={subtitleList(values)}
        onReorder={changed}
      />
      <CheckField
        name="legenda-so-estes"
        checked={values.onlySubtitleLanguages}
      >
        {PLAYBACK_LABELS.onlySubtitleLanguages}
      </CheckField>
      <CheckField
        name="legenda-audio-diferente"
        checked={values.subtitlesOnlyWhenAudioDiffers}
      >
        {PLAYBACK_LABELS.subtitlesOnlyWhenAudioDiffers}
      </CheckField>
      <CheckField name="legenda-sincronizar" checked={values.subtitleAutosync}>
        {PLAYBACK_LABELS.subtitleAutosync}
      </CheckField>
    </Panel>
  )
}

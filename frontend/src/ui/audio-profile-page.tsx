import { useEffect } from 'react'
import { useRouter } from '@tanstack/react-router'
import type { PlaybackProfile, PlaybackProfileJson } from '@filmes/engine'
import {
  LANGUAGES,
  PREFERRED_AUDIO,
  PLAYBACK_QUALITIES,
  myProfilePathOf,
} from '@filmes/finder/settings'
import { FoldRow } from './ds/fold-row'
import { Halves } from './ds/halves'
import { Panel } from './ds/panel'
import { BrowserQuality, BrowserStorage } from './finder-settings'
import { PreferenceSelect, PreferencesForm } from './preferences-form'
import { SettingsScreen } from './settings-head'
import { Checkbox } from './shadcn/checkbox'
import { SubtitleAppearanceFields } from './subtitle-appearance-fields'
import { SubtitleLanguages } from './subtitle-languages'

const QUALITIES = PLAYBACK_QUALITIES.map(
  ({ value, label }) => [value, label] as const,
)

/** A link from before #2961 to her Avatar or her PIN on this page goes on
 * to Meu perfil. Only the browser sees the `#`. */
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
            {(changed) => (
              <Halves
                className="gap-section"
                left={
                  <>
                    <AudioSection values={values} />
                    <SubtitleSection values={values} changed={changed} />
                  </>
                }
                right={
                  <>
                    <Panel
                      id="aparencia-da-legenda"
                      title="Aparência da legenda"
                    >
                      <SubtitleAppearanceFields initial={values} />
                    </Panel>
                    <VideoSection values={values} other={other} />
                    <EpisodeSection values={values} />
                  </>
                }
              />
            )}
          </PreferencesForm>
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

/** A yes or no of the form, posted as `sim`, its words at the right. */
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
    <label className="flex min-h-control cursor-pointer items-center gap-3 text-body-m text-fg">
      <Checkbox name={name} value="sim" defaultChecked={checked} />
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
        Reproduzir o próximo episódio automaticamente
      </CheckField>
      <CheckField name="pular-aberturas" checked={values.autoSkip}>
        Pular aberturas e resumos automaticamente
      </CheckField>
    </Panel>
  )
}

function AudioSection({ values }: { values: PlaybackProfile }) {
  return (
    <Panel
      id="audio"
      title="Áudio"
      lead="Se faltar o idioma preferido, o Finder tenta o alternativo."
    >
      <PreferenceSelect
        name="audio-preferido"
        label="Idioma de áudio preferido"
        options={PREFERRED_AUDIO}
        defaultValue={values.preferredAudioLanguage}
      />
      <PreferenceSelect
        name="audio-alternativo"
        label="Idioma de áudio alternativo"
        options={LANGUAGES}
        defaultValue={values.fallbackAudioLanguage}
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
      <SubtitleLanguages
        onReorder={changed}
        initial={[values.subtitleLanguage, ...values.subtitleFallbacks]}
      />
      <CheckField
        name="legenda-audio-diferente"
        checked={values.subtitlesOnlyWhenAudioDiffers}
      >
        Só mostrar legendas quando o áudio não estiver no meu idioma
      </CheckField>
      <CheckField name="legenda-sincronizar" checked={values.subtitleAutosync}>
        Sincronizar automaticamente as legendas feitas para outra versão do
        filme
      </CheckField>
    </Panel>
  )
}

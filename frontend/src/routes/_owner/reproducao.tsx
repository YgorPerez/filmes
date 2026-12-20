import { type ReactNode, useEffect, useRef, useState } from 'react'
import { createFileRoute, useRouter } from '@tanstack/react-router'
import { YOU_BACK } from '#/ui/dates'
import { pendingShape } from '#/ui/page-pending'
import { readAudioProfile } from '#/content/people'
import type { PlaybackProfile, PlaybackProfileJson } from '@filmes/engine'
import { audioProfileSubmit, avatarSubmit } from '#/content/people-mutations'
import {
  AUDIO_PROFILE_ACTION,
  AVATAR_ACTION,
  personPath,
} from '#/content/paths'
import { AvatarGallery } from '#/ui/ds/avatar-gallery'
import { Alert, PlainNotice } from '#/ui/ds/notice'
import { buttonClass } from '#/ui/ds/button-class'
import { Screen } from '#/ui/ds/page-head'
import { Section, SelectField } from '#/ui/person-parts'
import { useHydrated } from '#/ui/post-form'
import { DeviceSettings, HouseholdSettings } from '#/ui/finder-settings'
import { SubtitleLanguages } from '#/ui/subtitle-languages'
import {
  SETTINGS,
  LANGUAGES,
  PREFERRED_AUDIO,
  PLAYBACK_QUALITIES,
} from '@filmes/finder/settings'
import { SubtitleAppearanceFields } from '#/ui/subtitle-appearance-fields'

export const Route = createFileRoute('/_owner/reproducao')({
  validateSearch: (search: Record<string, unknown>) => ({
    pessoa:
      typeof search.pessoa === 'string' && search.pessoa !== ''
        ? search.pessoa
        : undefined,
    feito:
      search.feito === 'pin' ||
      search.feito === 'removido' ||
      search.feito === 'avatar'
        ? search.feito
        : search.feito === 'salvo'
          ? ('salvo' as const)
          : undefined,
    erro:
      typeof search.erro === 'string' && search.erro !== ''
        ? search.erro
        : undefined,
  }),
  loaderDeps: ({ search }) => ({ pessoa: search.pessoa }),
  loader: ({ deps }) => readAudioProfile({ data: deps.pessoa }),
  component: AudioProfileRoute,
  pendingComponent: pendingShape('person'),
})

function AudioProfileRoute() {
  const { pessoa, feito, erro } = Route.useSearch()
  return (
    <PlaybackSettings
      profile={Route.useLoaderData()}
      other={pessoa !== undefined}
      done={feito === 'salvo'}
      refusal={erro !== undefined}
    />
  )
}

const options = (list: typeof LANGUAGES) =>
  list.map(([value, label]) => ({ value, label }))
const AUDIO_OPTIONS = options(PREFERRED_AUDIO)
const LANGUAGE_OPTIONS = options(LANGUAGES)

/** The page when her preferences could not be read. */
function Unreadable({ title, back }: ReturnType<typeof headOf>) {
  return (
    <Screen
      title={title}
      lead="Preferências de reprodução do Finder."
      back={back}
    >
      <Alert>
        Não deu para ler suas preferências agora. Tente de novo daqui a pouco.
      </Alert>
    </Screen>
  )
}

/** Capture after React has written the ordered languages and preset fields.
 * A slow response must never overwrite a more recent choice. */
function usePreferenceSave(avatar: boolean) {
  const router = useRouter()
  const form = useRef<HTMLFormElement>(null)
  const pending = useRef<Promise<void> | null>(null)
  const latest = useRef(0)
  const [revision, setRevision] = useState(0)
  const [status, setStatus] = useState<'saving' | 'saved' | 'failed'>()
  function changed() {
    setStatus('saving')
    setRevision((n) => n + 1)
  }
  useEffect(() => {
    if (!revision || !form.current) return
    latest.current = revision
    const fields = new FormData(form.current)
    pending.current = (pending.current ?? Promise.resolve()).then(async () => {
      if (revision !== latest.current) return
      try {
        const result = avatar
          ? await avatarSubmit(AVATAR_ACTION, fields)
          : await audioProfileSubmit(AUDIO_PROFILE_ACTION, fields)
        if (!result.to?.endsWith(avatar ? '?feito=avatar' : '?feito=salvo')) {
          if (revision === latest.current) setStatus('failed')
          return
        }
        router.clearCache()
        void router.options.context.queryClient.invalidateQueries({
          refetchType: 'none',
        })
        if (revision === latest.current) setStatus('saved')
      } catch {
        if (revision === latest.current) setStatus('failed')
      }
    })
  }, [avatar, revision, router])
  return { form, changed, status }
}

function PreferencesForm({
  person,
  avatar = false,
  label,
  children,
}: {
  person: string
  avatar?: boolean
  label: string
  children: (changed: () => void) => ReactNode
}) {
  const { form, changed, status } = usePreferenceSave(avatar)
  return (
    <form
      ref={form}
      inert={!useHydrated()}
      aria-label={label}
      className="flex flex-col gap-xl"
      onChange={changed}
    >
      <input type="hidden" name="pessoa" value={person} />
      {children(changed)}
      {status && (
        <div className="sticky bottom-4 z-10 rounded-lg border border-line bg-raised p-4">
          {status === 'failed' ? (
            <div role="alert" className="flex flex-wrap items-center gap-2">
              Não foi possível salvar. Confira a conexão.
              <button type="button" onClick={changed} className={buttonClass()}>
                Tentar novamente
              </button>
            </div>
          ) : (
            <p role="status">
              {status === 'saving'
                ? 'Salvando…'
                : avatar
                  ? 'Avatar salvo.'
                  : 'Preferências salvas.'}
            </p>
          )}
        </div>
      )}
    </form>
  )
}

function PlaybackSettings({
  profile,
  other,
  done,
  refusal,
}: {
  profile: PlaybackProfileJson | null
  other: boolean
  done?: boolean
  refusal?: boolean
}) {
  const { title, back } = headOf(profile, other)
  if (profile === null) return <Unreadable title={title} back={back} />
  const { profile: values } = profile
  return (
    <Screen title={title} lead={SETTINGS.profile.lead} back={back}>
      {done && <PlainNotice>Preferências salvas.</PlainNotice>}
      {refusal && (
        <Alert>Não deu para salvar. Confira as opções e tente de novo.</Alert>
      )}
      <h2 className="text-title-m">
        {SETTINGS.profile.title} · {profile.name}
      </h2>
      <PreferencesForm
        key={profile.person}
        person={profile.person}
        label={title}
      >
        {(changed) => (
          <>
            <AudioSection values={values} />
            <SubtitleSection values={values} changed={changed} />
            <AppearanceSection values={values} />
            <Section
              id="video"
              title="Vídeo"
              lead="Esta preferência acompanha o perfil. Em Auto, vale a qualidade máxima de cada aparelho."
            >
              <SelectField
                name="qualidade"
                label="Qualidade"
                options={PLAYBACK_QUALITIES}
                defaultValue={String(values.maxResolution)}
              />
            </Section>
            <EpisodeSection values={values} />
          </>
        )}
      </PreferencesForm>
      <AvatarSection profile={profile} />
      <PinSettings profile={profile} />
      {!other && (
        <>
          <DeviceSettings />
          <HouseholdSettings />
        </>
      )}
    </Screen>
  )
}

/** Her Avatar (#1951): the picker on the phone, the TV and the web shows
 * it in her initial's place. */
function AvatarSection({ profile }: { profile: PlaybackProfileJson }) {
  const { feito } = Route.useSearch()
  return (
    <Section
      id="avatar"
      title="Avatar"
      lead="Aparece em “Quem está assistindo?” e no menu, no navegador, no celular e na TV."
    >
      {feito === 'avatar' && <PlainNotice>Avatar salvo.</PlainNotice>}
      <PreferencesForm
        key={profile.person}
        person={profile.person}
        label="Avatar"
        avatar
      >
        {() => (
          <AvatarGallery
            person={{
              name: profile.name,
              initial: profile.name.slice(0, 1).toUpperCase(),
              color: 1,
            }}
            {...(profile.avatar && { current: profile.avatar })}
          />
        )}
      </PreferencesForm>
    </Section>
  )
}

function EpisodeSection({ values }: { values: PlaybackProfile }) {
  return (
    <Section
      id="episodios"
      title="Episódios"
      lead="Você tem 10 segundos para cancelar antes de começar o próximo episódio."
    >
      <label className="flex min-h-touch items-start gap-3 text-body text-ink">
        <input
          type="checkbox"
          name="reproducao-automatica"
          value="sim"
          defaultChecked={values.autoplay}
          className="mt-1 size-5 shrink-0 accent-ink"
        />
        Reproduzir o próximo episódio automaticamente
      </label>
      <label className="flex min-h-touch items-start gap-3 text-body text-ink">
        <input
          type="checkbox"
          name="pular-aberturas"
          value="sim"
          defaultChecked={values.autoSkip}
          className="mt-1 size-5 shrink-0 accent-ink"
        />
        Pular aberturas e resumos automaticamente
      </label>
    </Section>
  )
}

function AudioSection({ values }: { values: PlaybackProfile }) {
  return (
    <Section
      id="audio"
      title="Áudio"
      lead="Com áudio original, o Finder mantém a faixa principal. Se você escolher um idioma, o Finder tenta o alternativo quando ele faltar."
    >
      <SelectField
        name="audio-preferido"
        label="Idioma de áudio preferido"
        options={AUDIO_OPTIONS}
        defaultValue={values.preferredAudioLanguage}
      />
      <SelectField
        name="audio-alternativo"
        label="Idioma de áudio alternativo"
        options={LANGUAGE_OPTIONS}
        defaultValue={values.fallbackAudioLanguage}
      />
    </Section>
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
    <Section
      id="legendas"
      title="Legendas"
      lead="Escolha os idiomas, quando mostrá-las e como aparecem. O primeiro idioma que o filme tiver começa sozinho, e o player lista os seus idiomas primeiro."
    >
      <SubtitleLanguages
        onReorder={changed}
        initial={[values.subtitleLanguage, ...values.subtitleFallbacks]}
      />
      <label className="flex min-h-touch items-start gap-3 text-body text-ink">
        <input
          type="checkbox"
          name="legenda-audio-diferente"
          value="sim"
          defaultChecked={values.subtitlesOnlyWhenAudioDiffers}
          className="mt-1 size-5 shrink-0 accent-ink"
        />
        <span>
          Só mostrar legendas quando o áudio não estiver no meu idioma
        </span>
      </label>
      <label className="flex min-h-touch items-start gap-3 text-body text-ink">
        <input
          type="checkbox"
          name="legenda-sincronizar"
          value="sim"
          defaultChecked={values.subtitleAutosync}
          className="mt-1 size-5 shrink-0 accent-ink"
        />
        <span>
          Sincronizar automaticamente as legendas feitas para outra versão do
          filme
        </span>
      </label>
    </Section>
  )
}

/** Aparência da legenda (#2045): the same presets and options as the
 * player's Opções, saved with the rest. */
function AppearanceSection({ values }: { values: PlaybackProfile }) {
  return (
    <Section
      id="aparencia-da-legenda"
      title="Aparência da legenda"
      lead="Vale no navegador, no celular e na TV. Também dá para mudar no player, em Opções."
    >
      <SubtitleAppearanceFields initial={values} />
    </Section>
  )
}

/** The title and the way back: Você for her, the page of the Pessoa
 * she keeps otherwise. */
function headOf(profile: PlaybackProfileJson | null, other: boolean) {
  const person = other ? profile?.person : undefined
  if (person === undefined)
    return {
      title: 'Reprodução',
      back: YOU_BACK,
    }
  const name = profile?.name ?? person
  return {
    title: `Reprodução de ${name}`,
    back: { href: personPath(person, false), label: name },
  }
}

function PinSettings({ profile }: { profile: PlaybackProfileJson }) {
  const { feito } = Route.useSearch()
  return (
    <Section
      id="pin"
      title="PIN do perfil"
      lead="No acesso compartilhado, o Finder pede quatro dígitos para abrir este perfil. Você pode trocar o PIN aqui."
    >
      {feito === 'pin' && <PlainNotice>PIN atualizado.</PlainNotice>}
      {feito === 'removido' && <PlainNotice>PIN removido.</PlainNotice>}
      <form
        method="post"
        action="/api/casa/pin"
        className="flex flex-wrap items-end gap-3"
      >
        <input type="hidden" name="pessoa" value={profile.person} />
        <label className="flex flex-col gap-2">
          Novo PIN
          <input
            className="min-h-touch w-36 rounded-md border border-line bg-surface px-3"
            type="password"
            inputMode="numeric"
            autoComplete="new-password"
            name="pin"
            required
            pattern="[0-9]{4}"
            maxLength={4}
          />
        </label>
        <button className={buttonClass({ variant: 'secondary' })} type="submit">
          Salvar PIN
        </button>
        {profile.protected && (
          <button
            className={buttonClass({ variant: 'quiet' })}
            type="submit"
            formNoValidate
            name="remover"
            value="sim"
          >
            Remover PIN
          </button>
        )}
      </form>
    </Section>
  )
}

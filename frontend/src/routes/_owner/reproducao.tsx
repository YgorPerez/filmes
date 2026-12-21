import { createFileRoute } from '@tanstack/react-router'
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
import { Section, SelectField, Submit } from '#/ui/person-parts'
import { ValidatedForm } from '#/ui/post-form'
import { SubtitleLanguages } from '#/ui/subtitle-languages'
import {
  LANGUAGES,
  PREFERRED_AUDIO,
  SETTINGS,
  THEME_OPTIONS,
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

const options = (list: typeof LANGUAGES) =>
  list.map(([value, label]) => ({ value, label }))
const AUDIO_OPTIONS = options(PREFERRED_AUDIO)
const LANGUAGE_OPTIONS = options(LANGUAGES)

function AudioProfileRoute() {
  const { pessoa, feito, erro } = Route.useSearch()
  const profile = Route.useLoaderData()
  const { title, back } = headOf(profile, pessoa !== undefined)
  return (
    <Screen
      title={title}
      lead="Suas preferências valem no navegador, no celular e na TV."
      back={back}
    >
      {feito === 'salvo' && <PlainNotice>Preferências salvas.</PlainNotice>}
      {erro && (
        <Alert>Não deu para salvar. Confira as opções e tente de novo.</Alert>
      )}
      {profile ? (
        <>
          <Preferences profile={profile} title={title} />
          <AvatarSection profile={profile} />
          <PinSettings profile={profile} />
        </>
      ) : (
        <Alert>Não deu para ler suas preferências. Tente de novo.</Alert>
      )}
    </Screen>
  )
}

function Preferences({
  profile,
  title,
}: {
  profile: PlaybackProfileJson
  title: string
}) {
  const { profile: values } = profile
  return (
    <ValidatedForm
      submit={audioProfileSubmit}
      values={{ pessoa: profile.person }}
      key={JSON.stringify(values)}
      action={AUDIO_PROFILE_ACTION}
      label={title}
      className="flex flex-col gap-xl"
    >
      {(busy) => (
        <>
          <SelectField
            name="tema"
            label="Tema no celular e na web"
            hint="Catálogo, títulos, player e TV ficam sempre no escuro."
            options={options(THEME_OPTIONS)}
            defaultValue={values.theme ?? 'system'}
          />
          <AudioSection values={values} />
          <SubtitleSection values={values} />
          <AppearanceSection values={values} />
          <Section
            id="video"
            title="Vídeo"
            lead="Auto segue o limite do aparelho. 720p economiza dados."
          >
            <SelectField
              name="qualidade"
              label="Qualidade"
              options={PLAYBACK_QUALITIES}
              defaultValue={String(values.maxResolution)}
            />
          </Section>
          <EpisodeSection values={values} />
          <Submit variant="primary" disabled={busy}>
            Salvar preferências
          </Submit>
        </>
      )}
    </ValidatedForm>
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
      lead="Aparece em “Quem vai assistir?” e no menu, no navegador, no celular e na TV."
    >
      {feito === 'avatar' && <PlainNotice>Avatar salvo.</PlainNotice>}
      <ValidatedForm
        submit={avatarSubmit}
        values={{ pessoa: profile.person }}
        key={profile.avatar ?? ''}
        action={AVATAR_ACTION}
        label="Avatar"
        className="flex flex-col gap-4"
      >
        {(busy) => (
          <>
            <AvatarGallery
              person={{
                name: profile.name,
                initial: profile.name.slice(0, 1).toUpperCase(),
                color: 1,
              }}
              {...(profile.avatar && { current: profile.avatar })}
            />
            <Submit disabled={busy}>Salvar avatar</Submit>
          </>
        )}
      </ValidatedForm>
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
      lead="Se faltar o idioma preferido, o Finder tenta o alternativo. Áudio original mantém a faixa principal."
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

function SubtitleSection({ values }: { values: PlaybackProfile }) {
  return (
    <Section
      id="legendas"
      title="Legendas"
      lead="O primeiro idioma disponível começa sozinho. Seus idiomas aparecem primeiro no player."
    >
      <SubtitleLanguages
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
      lead="Também dá para mudar em Opções no player."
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
      lead={
        profile.protected
          ? 'Este perfil pede um PIN de quatro dígitos para abrir na Casa.'
          : SETTINGS.withoutPin
      }
    >
      <p>{SETTINGS.pinAccess}</p>
      {profile.protected && <p>{SETTINGS.withoutPin}</p>}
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

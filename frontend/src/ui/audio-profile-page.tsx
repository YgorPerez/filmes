import type { PlaybackProfile, PlaybackProfileJson } from '@filmes/engine'
import { AUDIO_PROFILE_ACTION } from '#/content/audio-profile'
import { audioProfileSubmit } from '#/content/people-mutations'
import { personPath } from '#/content/paths'
import { Alert, PlainNotice } from './ds/notice'
import { Screen } from './ds/page-head'
import { Section, SelectField, Submit } from './person-parts'
import { ValidatedForm } from './post-form'

const LANGUAGES = [
  ['pt-BR', 'Português (Brasil)'],
  ['en', 'Inglês'],
  ['es', 'Espanhol'],
  ['fr', 'Francês'],
  ['de', 'Alemão'],
  ['it', 'Italiano'],
  ['ja', 'Japonês'],
  ['ko', 'Coreano'],
  ['zh', 'Chinês'],
  ['ru', 'Russo'],
  ['hi', 'Hindi'],
  ['ar', 'Árabe'],
] as const

const LANGUAGE_OPTIONS = LANGUAGES.map(([value, label]) => ({ value, label }))

const SIZE = [
  { value: 'small', label: 'Pequena' },
  { value: 'medium', label: 'Média' },
  { value: 'large', label: 'Grande' },
]

const STYLE = [
  { value: 'white', label: 'Branca' },
  { value: 'yellow', label: 'Amarela' },
  { value: 'cyan', label: 'Ciano' },
  { value: 'green', label: 'Verde' },
]

export function AudioProfilePage({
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
  if (profile === null)
    return (
      <Screen
        title={title}
        lead="Preferências de reprodução do Finder TV."
        back={back}
      >
        <Alert>
          Não deu para ler suas preferências agora. Tente de novo daqui a pouco.
        </Alert>
      </Screen>
    )
  const { profile: values } = profile
  return (
    <Screen
      title={title}
      lead="O Finder TV usa estas preferências quando escolhe o áudio e as legendas para você."
      back={back}
    >
      {done && <PlainNotice>Preferências salvas.</PlainNotice>}
      {refusal && (
        <Alert>Não deu para salvar. Confira as opções e tente de novo.</Alert>
      )}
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
            <AudioSection values={values} />
            <SubtitleSection values={values} />
            <Submit variant="primary" disabled={busy}>
              Salvar preferências
            </Submit>
          </>
        )}
      </ValidatedForm>
    </Screen>
  )
}

function AudioSection({ values }: { values: PlaybackProfile }) {
  return (
    <Section
      id="audio"
      title="Áudio"
      lead="O TV tenta primeiro o idioma preferido e depois o alternativo."
    >
      <SelectField
        name="audio-preferido"
        label="Idioma de áudio preferido"
        options={LANGUAGE_OPTIONS}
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
      lead="Escolha o idioma, quando mostrá-las e como aparecem."
    >
      <SelectField
        name="legenda-idioma"
        label="Idioma das legendas"
        options={LANGUAGE_OPTIONS}
        defaultValue={values.subtitleLanguage}
      />
      <label className="flex items-start gap-3 text-body text-ink">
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
      <SelectField
        name="legenda-tamanho"
        label="Tamanho da legenda"
        options={SIZE}
        defaultValue={values.subtitleSize}
      />
      <SelectField
        name="legenda-estilo"
        label="Cor da legenda"
        options={STYLE}
        defaultValue={values.subtitleStyle}
      />
    </Section>
  )
}

/** The title and the way back: Meu gosto for her, the page of the Pessoa
 * she keeps otherwise. */
function headOf(profile: PlaybackProfileJson | null, other: boolean) {
  const person = other ? profile?.person : undefined
  if (person === undefined)
    return {
      title: 'Áudio e legendas',
      back: { href: '/meu-gosto', label: 'Meu gosto' },
    }
  const name = profile?.name ?? person
  return {
    title: `Áudio e legendas de ${name}`,
    back: { href: personPath(person, false), label: name },
  }
}

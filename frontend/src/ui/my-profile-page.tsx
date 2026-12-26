import type { PlaybackProfileJson } from '@filmes/engine'
import { personColors } from '@filmes/engine/person-colors'
import {
  PLAYBACK_LABELS,
  SETTINGS,
  THEME_OPTIONS,
} from '@filmes/finder/settings'
import { AvatarGallery, GalleryAvatar } from './ds/avatar-gallery'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { useCasaSignIn } from './profile-follow'
import { FoldRow } from './ds/fold-row'
import { Alert, PlainNotice } from './ds/notice'
import { Halves } from './ds/halves'
import { Panel } from './ds/panel'
import { PreferenceSelect, PreferencesForm } from './preferences-form'
import { SettingsScreen } from './settings-head'
import { Input } from './shadcn/input'

const DONE: Readonly<Record<string, string>> = {
  pin: 'PIN atualizado.',
  removido: 'PIN removido.',
  /** Back from "Esqueci o PIN" (#3678). */
  google: 'O Google confirmou que é você. Escolha um PIN novo.',
}

/** `/voce/perfil`: what is hers and not of the playback (#2961): her Avatar,
 * the PIN that guards her profile in the Casa and the theme. */
export function MyProfile({
  profile,
  other,
  done,
  refusal,
}: {
  profile: PlaybackProfileJson | null
  other: boolean
  /** What the address says of the PIN she just sent. */
  done?: string | undefined
  refusal?: boolean
}) {
  return (
    <SettingsScreen
      title={other ? 'Perfil' : SETTINGS.profile.title}
      profile={profile}
      other={other}
    >
      {(read) => (
        <Halves
          left={<AvatarSection profile={read} />}
          right={
            <>
              <PinSection profile={read} done={done} refusal={refusal} />
              <ThemeSection profile={read} />
            </>
          }
        />
      )}
    </SettingsScreen>
  )
}

/** Her face and name, and the gallery under them (#1951). */
function AvatarSection({ profile }: { profile: PlaybackProfileJson }) {
  const { person: id, name, avatar } = profile
  const person = {
    name,
    initial: name.slice(0, 1).toUpperCase(),
    color: personColors([id]).get(id) ?? 1,
  }
  return (
    <Panel
      head={
        <div className="flex items-center gap-4">
          <GalleryAvatar
            key={avatar}
            person={person}
            {...(avatar && { avatar })}
          />
          <h2 id="avatar" className="min-w-0 text-title-l wrap-anywhere">
            {name}
          </h2>
        </div>
      }
    >
      <PreferencesForm key={id} person={id} label="Avatar" avatar>
        {() => (
          <FoldRow summary="Trocar avatar">
            <AvatarGallery
              person={person}
              {...(avatar && { current: avatar })}
            />
          </FoldRow>
        )}
      </PreferencesForm>
    </Panel>
  )
}

function ThemeSection({ profile }: { profile: PlaybackProfileJson }) {
  return (
    <PreferencesForm
      key={profile.person}
      person={profile.person}
      label="Aparência"
    >
      {() => (
        <Panel
          id="aparencia"
          title="Aparência"
          lead="Catálogo, títulos, player e TV ficam sempre no escuro."
        >
          <PreferenceSelect
            name="tema"
            label={PLAYBACK_LABELS.theme}
            options={THEME_OPTIONS}
            defaultValue={profile.profile.theme ?? 'system'}
          />
        </Panel>
      )}
    </PreferencesForm>
  )
}

/** The PIN of her profile. The server asks her to confirm her Conta before
 * it takes a new one or removes it. */
function PinSection({
  profile,
  done,
  refusal,
}: {
  profile: PlaybackProfileJson
  done?: string | undefined
  refusal?: boolean
}) {
  const signIn = useCasaSignIn()
  return (
    <Panel
      id="pin"
      title="PIN do perfil"
      lead={
        profile.protected
          ? 'Este perfil pede um PIN de quatro dígitos para abrir na Casa.'
          : SETTINGS.withoutPin
      }
    >
      <p className="text-body-m text-fg-2">
        {signIn
          ? 'O PIN só muda com o login do Google de quem é dono do perfil.'
          : SETTINGS.pinAccess}
      </p>
      {done && Object.hasOwn(DONE, done) && (
        <PlainNotice>{DONE[done]}</PlainNotice>
      )}
      {refusal && <Alert>Não deu para salvar o PIN. Use quatro números.</Alert>}
      {signIn ? (
        <AppLink
          href={signIn}
          className={buttonClass({
            variant: 'secondary',
            className: 'self-start',
          })}
        >
          Entrar
        </AppLink>
      ) : (
        <PinForm profile={profile} />
      )}
    </Panel>
  )
}

function PinForm({ profile }: { profile: PlaybackProfileJson }) {
  return (
    <form
      method="post"
      action="/api/casa/pin"
      className="flex flex-wrap items-end gap-3"
    >
      <input type="hidden" name="pessoa" value={profile.person} />
      <label className="flex flex-col gap-2 text-control-s">
        Novo PIN
        <Input
          className="w-36"
          type="password"
          inputMode="numeric"
          autoComplete="new-password"
          name="pin"
          required
          pattern="[0-9]{4}"
          maxLength={4}
        />
      </label>
      <Button variant="secondary" type="submit">
        Salvar PIN
      </Button>
      {profile.protected && (
        <Button
          variant="quiet"
          type="submit"
          formNoValidate
          name="remover"
          value="sim"
        >
          Remover PIN
        </Button>
      )}
    </form>
  )
}

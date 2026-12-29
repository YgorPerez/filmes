import type { PlaybackProfileJson } from '@filmes/engine'
import { personColors } from '@filmes/engine/person-colors'
import {
  MAIN_NAME_OPTIONS,
  PLAYBACK_LABELS,
  SECOND_NAME_OPTIONS,
  SETTINGS,
  THEME_OPTIONS,
  TITLE_NAMES,
} from '@filmes/finder/settings'
import { lazy, Suspense } from 'react'
import type { ProfileNotice } from '#/content/owner'
import { AvatarGallery, GalleryAvatar } from './ds/avatar-gallery'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { YOU_BACK } from './dates'
import { useCasaSignIn } from './profile-follow'
import { FoldRow } from './ds/fold-row'
import { Alert, PlainNotice } from './ds/notice'
import { Halves } from './ds/halves'
import { Panel } from './ds/panel'
import { PreferenceSelect, PreferencesForm } from './preferences-form'
import { SettingsScreen } from './settings-head'
import { Input } from './shadcn/input'

/** Apart: only a profile someone else opened draws it here. */
const ProfileSwitch = lazy(() =>
  import('./profile').then((parts) => ({ default: parts.ProfileSwitch })),
)

const DONE: Readonly<Record<string, string>> = {
  pin: 'PIN atualizado.',
  removido: 'PIN removido.',
  /** Back from "Esqueci o PIN" (#3678). */
  google: 'O Google confirmou que é você. Escolha um PIN novo.',
}

/** `/voce/perfil`, Editar perfil of Você: what is hers and not of the playback (#2961): her Avatar,
 * the PIN that guards her profile in the Casa and the theme. In a profile
 * someone else opened, also whether its Perfil is open: Conta, which has it
 * otherwise, takes her own sign-in (#3671). */
export function MyProfile({
  profile,
  other,
  borrowed = false,
  visibility,
  notice,
  done,
  refusal,
}: {
  profile: PlaybackProfileJson | null
  other: boolean
  /** Someone else opened this profile. */
  borrowed?: boolean | undefined
  /** Her Perfil's switches; null without a Perfil. */
  visibility?: Visibility | null
  /** What they did. */
  notice?: ProfileNotice | undefined
  /** What the address says of the PIN she just sent. */
  done?: string | undefined
  refusal?: boolean
}) {
  return (
    <SettingsScreen
      title={other ? 'Perfil' : SETTINGS.profile.title}
      profile={profile}
      other={other}
      back={YOU_BACK}
    >
      {(read) => (
        <Halves
          left={
            <>
              <AvatarSection profile={read} />
              {visibility && (
                <Suspense fallback={null}>
                  <ProfileSwitch
                    handle={visibility.handle}
                    open={visibility.public}
                    showHistory={visibility.showHistory}
                    notice={notice}
                  />
                </Suspense>
              )}
            </>
          }
          right={
            <>
              {borrowed ? (
                <ClosedPin profile={read} />
              ) : (
                <PinSection profile={read} done={done} refusal={refusal} />
              )}
              <NamesSection profile={read} />
              <ThemeSection profile={read} />
            </>
          }
        />
      )}
    </SettingsScreen>
  )
}

type Visibility = { handle: string; public: boolean; showHistory: boolean }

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
      <PreferencesForm key={id} person={id} label="Avatar" saves="avatar">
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

/** The names of a title she reads (#4187): the main one and the one beside it. */
function NamesSection({ profile }: { profile: PlaybackProfileJson }) {
  const { main = 'brazilian', second = 'automatic' } = profile.titleNames ?? {}
  return (
    <PreferencesForm
      key={profile.person}
      person={profile.person}
      label={TITLE_NAMES.title}
      saves="names"
    >
      {() => (
        <Panel id="nomes" title={TITLE_NAMES.title} lead={TITLE_NAMES.lead}>
          <PreferenceSelect
            name="nome-principal"
            label={TITLE_NAMES.main}
            options={MAIN_NAME_OPTIONS}
            defaultValue={main}
          />
          <PreferenceSelect
            name="segundo-nome"
            label={TITLE_NAMES.second}
            options={SECOND_NAME_OPTIONS}
            defaultValue={second}
          />
        </Panel>
      )}
    </PreferencesForm>
  )
}

function ThemeSection({ profile }: { profile: PlaybackProfileJson }) {
  return (
    <PreferencesForm
      key={profile.person}
      person={profile.person}
      label="Aparência"
      saves="theme"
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

const pinLead = (profile: PlaybackProfileJson) =>
  profile.protected ? SETTINGS.withPin : SETTINGS.withoutPin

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
  return (
    <Panel id="pin" title="PIN do perfil" lead={pinLead(profile)}>
      <p className="text-body-m text-fg-2">{SETTINGS.pinAccess}</p>
      {done && Object.hasOwn(DONE, done) && (
        <PlainNotice>{DONE[done]}</PlainNotice>
      )}
      {refusal && <Alert>Não deu para salvar o PIN. Use quatro números.</Alert>}
      <PinForm profile={profile} />
    </Panel>
  )
}

/** The PIN of a profile someone else opened: why it does not change here, and
 * the way to the login on a Casa's browser, where nobody is signed in. */
function ClosedPin({ profile }: { profile: PlaybackProfileJson }) {
  const signIn = useCasaSignIn()
  return (
    <Panel id="pin" title="PIN do perfil" lead={pinLead(profile)}>
      <p className="text-body-m text-fg-2">{SETTINGS.pinOwner}</p>
      {signIn && (
        <AppLink
          href={signIn}
          className={buttonClass({
            variant: 'secondary',
            className: 'self-start',
          })}
        >
          Entrar
        </AppLink>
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

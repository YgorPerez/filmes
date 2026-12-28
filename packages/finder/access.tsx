import {
  createContext,
  useContext,
  useMemo,
  useEffect,
  useState,
  type ReactNode,
  type Ref,
} from 'react'
import { ABOUT } from './about-words'
import { useColors } from './palette'
import { optionRowLabel } from './player-options'
import { CHOICE_LABEL, choiceVariant } from './choice-look'
import { Avatar, AvatarFallback, AvatarImage } from './ui/avatar'
import { Button } from './ui/button'
import { Dialog, DialogContent } from './ui/dialog'
import { PageTitle, ReadingRow, SectionTitle } from './page-parts'
import { StarScale } from './star-scale'
import { starsLabel } from './stars'
import { TextField } from './text-field'
import { ink, alert } from './cinema'
import {
  BackHandler,
  ScrollView,
  Text,
  View,
  TVFocusGuideView,
  type PressableProps,
} from 'react-native'
import type { ViewNode } from './native-refs'
import { HouseholdSignIn, ViewerRating } from './screens'
import { pinAttempt, chooseViewer, type Profile } from './client'
import { pinRefusal } from './pin-wait'
import { avatarImage } from './avatars'
import { PROFILE_MENU } from './profile-menu-words'
import { cn } from './cn'
import { personFill } from './person-mark'

/** The person's Avatar where she chose one (#1951), the app's PNG from
 * `origin`, else her initial on her colour, as on the site. */
export function ProfileAvatar({
  profile,
  size,
  origin,
}: {
  profile: Pick<Profile, 'name' | 'avatar'>
  size: number
  origin: string
}) {
  const image = avatarImage(profile.avatar?.id, 'png', origin)
  const color = profile.avatar?.color
  const fill = color ? personFill({ color }) : undefined
  // React Native Reusables' Avatar (#2748): the image, else her initial.
  return (
    <Avatar
      alt={profile.name}
      accessible={false}
      className="self-center"
      style={{ width: size, height: size }}
    >
      {image && <AvatarImage source={{ uri: image }} />}
      <AvatarFallback className={fill}>
        <Text
          className={cn('text-center', ink, fill && 'text-on-person')}
          style={{ fontSize: size / 2, lineHeight: size }}
          // Inside its circle, whatever the phone's font size.
          maxFontSizeMultiplier={1}
        >
          {profile.avatar?.initial ?? profile.name.slice(0, 1).toUpperCase()}
        </Text>
      </AvatarFallback>
    </Avatar>
  )
}

/** A choice in a grid of them is as tall as the others of its row, one of
 * whose words may take two lines (`ActionCell`). */
export const FillsCell = createContext(false)

/** A choice is a line of the TV's title list (`tv-title-list.tsx`, #3964): its
 * words start under the others', and it has no outline. */
export const LineChoices = createContext(false)

export function Choice({
  ref,
  onPress,
  onLongPress,
  onFocus,
  children,
  accessibilityLabel,
  accessibilityHint,
  accessibilityActions,
  onAccessibilityAction,
  expanded,
  excluded,
  selected,
  checked,
  compact = false,
  quiet = false,
  card = false,
  primary = false,
  danger = false,
  disabled,
  busy = false,
  preferred = false,
  width,
  testID,
}: {
  /** Optional when a primitive's trigger gives it (`asChild`, #2748). */
  onPress?: () => void
  onLongPress?: () => void
  onFocus?: () => void
  ref?: Ref<ViewNode>
  // The tag Android TV focus reports in FinderFocus (FinderHost.kt).
  testID?: string
  children: ReactNode
  accessibilityLabel?: string
  expanded?: boolean
  excluded?: boolean
  selected?: boolean
  checked?: boolean
  compact?: boolean
  quiet?: boolean
  card?: boolean
  primary?: boolean
  /** The error outline, for what cannot be undone (Excluir, Bloquear). */
  danger?: boolean
  /** Off: neutral, out of reach. Its words take the Button's colour, so
   * they are a `Text` of ui/text.tsx without a class. */
  disabled?: boolean
  /** What it asked for is on the way: a block stands for its words, as on the
   * filters' button while it counts, and `accessibilityLabel` says it. It
   * keeps the remote and takes no press. */
  busy?: boolean
  preferred?: boolean
  width?: number
} & Pick<
  PressableProps,
  'accessibilityHint' | 'accessibilityActions' | 'onAccessibilityAction'
>) {
  const fills = useContext(FillsCell)
  const variant = choiceVariant({ compact, quiet, card, primary, danger })
  const line = useContext(LineChoices) && !compact && variant === 'secondary'
  return (
    <Button
      ref={ref}
      focusable
      accessibilityLabel={accessibilityLabel}
      accessibilityHint={accessibilityHint}
      accessibilityActions={accessibilityActions}
      onAccessibilityAction={onAccessibilityAction}
      accessibilityRole={checked === undefined ? 'button' : 'switch'}
      accessibilityState={
        checked === undefined
          ? { selected, expanded, disabled, busy }
          : { checked, disabled }
      }
      hasTVPreferredFocus={preferred}
      disabled={disabled}
      onPress={busy ? undefined : onPress}
      onLongPress={onLongPress}
      onFocus={onFocus}
      testID={testID}
      variant={line ? 'quiet' : variant}
      size={compact ? 'chip' : card ? 'card' : 'default'}
      selected={selected}
      excluded={excluded}
      style={{ width }}
      className={line ? LINE : fills ? 'grow' : undefined}
    >
      {busy ? (
        <View className="my-1 h-4 w-32 rounded-xs bg-on-brand/25" />
      ) : (
        children
      )}
    </Button>
  )
}
/** Past the room the other lines keep for an icon. */
const LINE = 'm-[-3px] items-start pr-3.5 pl-11'
export const label = CHOICE_LABEL.secondary
/** A danger choice's words (Excluir, Bloquear), in the error colour. */
export const dangerLabel = CHOICE_LABEL.danger
/** The words on the screen's one velvet choice. */
export const primaryLabel = CHOICE_LABEL.primary
/** A quiet choice's words that leave or go back (Sair, Voltar). */
export const link = 'text-title-s text-brand-ink'
export function Credential({
  limit,
  title,
  value,
  change,
  secret,
  television,
  preferred = !secret && !value,
  named = false,
  submit,
}: {
  limit?: number
  title: string
  value: string
  change: (value: string) => void
  secret: boolean
  television: boolean
  preferred?: boolean
  /** Its name stays over it, as over the site's fields. */
  named?: boolean
  /** The keyboard's Enter sends the form, as a web form's last field does;
   * none, it moves to the next field. */
  submit?: () => void
}) {
  const field = (
    <TextField
      label={title}
      placeholder={named ? '' : undefined}
      television={television}
      preferred={preferred}
      secureTextEntry={secret}
      keyboardType={limit === 4 ? 'number-pad' : 'default'}
      autoCapitalize="none"
      autoCorrect={false}
      maxLength={limit ?? (secret ? 128 : 48)}
      value={value}
      onChangeText={change}
      returnKeyType={submit ? 'go' : undefined}
      onSubmitEditing={submit}
    />
  )
  if (!named) return field
  return (
    <View className="gap-1.5">
      {/* The field says it itself. */}
      <Text
        accessible={false}
        importantForAccessibility="no"
        className="text-control-s text-fg"
      >
        {title}
      </Text>
      {field}
    </View>
  )
}

/** The fields of one change, 16 apart, and its button, 24 from them
 * (DESIGN.md). */
export function FieldsForm({
  children,
  submit,
}: {
  children: ReactNode
  submit: ReactNode
}) {
  return (
    <View className="gap-6">
      <View className="gap-4">{children}</View>
      {submit}
    </View>
  )
}

/** The button that opens her browser (#3198), here and on Sua Conta. */
export const CONTINUE_ACCOUNT = 'Continuar com a minha Conta'

export function Login({
  editing,
  television,
  signIn,
  refused,
  noQr,
  pair,
  continueAccount,
  enterSession,
  downloads,
  about,
  report,
  returned,
}: {
  television: boolean
  editing: (active: boolean) => void
  signIn: (identifier: string, password: string) => void
  refused?: boolean
  /** The TV opens on its QR (#3039); here, it could not get one. */
  noQr?: boolean
  /** The TV's way in by the QR, first there. */
  pair: () => void
  /** The phone's first way in (#3198): her browser, and back. */
  continueAccount: () => void
  enterSession: () => void
  /** Only when this device has some. */
  downloads?: () => void
  about: () => void
  report: () => void
  /** Where she came back from: the TV's focus is on the way there. */
  returned?: 'pair' | 'downloads'
}) {
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  useEffect(() => {
    editing(Boolean(identifier || password))
    return () => editing(false)
  }, [editing, identifier, password])
  const toDownloads = returned === 'downloads' && !!downloads
  return (
    <>
      <PageTitle>Entrar no Finder</PageTitle>
      {noQr && (
        <Text accessibilityRole="alert" className={alert}>
          Não foi possível mostrar o QR. Confira a conexão e tente de novo em
          “Entrar com QR”.
        </Text>
      )}
      {television ? (
        <Choice primary preferred={!toDownloads} onPress={pair}>
          <Text className={primaryLabel}>Entrar com QR</Text>
        </Choice>
      ) : (
        <Choice primary onPress={continueAccount}>
          <Text className={primaryLabel}>{CONTINUE_ACCOUNT}</Text>
        </Choice>
      )}
      <SectionTitle>Com a senha da Casa</SectionTitle>
      {refused && (
        <Text accessibilityRole="alert" className={alert}>
          Confira o identificador e a senha da Casa.
        </Text>
      )}
      {/* Left has nothing beside the fields: the TV would jump to the
          narrower link under them (#2884). */}
      <TVFocusGuideView trapFocusLeft style={{ gap: 16 }}>
        <HouseholdSignIn
          setting={false}
          field={(name, title) => (
            <Credential
              key={name}
              television={television}
              title={title}
              secret={name === 'senha'}
              preferred={false}
              value={name === 'senha' ? password : identifier}
              change={name === 'senha' ? setPassword : setIdentifier}
              submit={
                name === 'senha' && identifier && password
                  ? () => signIn(identifier, password)
                  : undefined
              }
            />
          )}
          submit={(title) => (
            <Choice onPress={() => signIn(identifier, password)}>
              <Text className={label}>{title}</Text>
            </Choice>
          )}
        />
      </TVFocusGuideView>
      <Choice onPress={enterSession}>
        <Text className={label}>Tenho um código de Sessão</Text>
      </Choice>
      {downloads && (
        <Choice preferred={toDownloads} onPress={downloads}>
          <Text className={label}>Downloads neste aparelho</Text>
        </Choice>
      )}
      <View className="flex-row flex-wrap gap-4">
        <Choice quiet onPress={about}>
          <Text className={link}>{ABOUT.title}</Text>
        </Choice>
        <Choice quiet onPress={report}>
          <Text className={link}>{optionRowLabel('report')}</Text>
        </Choice>
      </View>
    </>
  )
}

export function PinPrompt({
  backToPicker = false,
  profile,
  unlock,
  done,
  cancel,
  everyone,
  television,
}: {
  backToPicker?: boolean
  profile: Pick<Profile, 'person' | 'name'>
  unlock: (person: string, pin: string) => Promise<void>
  done: () => void
  cancel: () => void
  /** The full picker, offered once a PIN did not open her. */
  everyone?: () => void
  television: boolean
}) {
  const attempt = useMemo(() => pinAttempt(profile.person), [profile.person])
  useEffect(() => attempt.cancel, [attempt])
  const [pin, setPin] = useState('')
  const [status, setStatus] = useState<'idle' | 'busy' | { failed: string }>(
    'idle',
  )
  /** How many PINs opened nobody. */
  const [failures, fail] = useState(0)
  useEffect(() => {
    if (!backToPicker) return
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      if (status !== 'busy') cancel()
      return true
    })
    return () => listener.remove()
  }, [backToPicker, cancel, status])
  return (
    <>
      <PageTitle>{PROFILE_MENU.pin(profile.name)}</PageTitle>
      {typeof status === 'object' && (
        <Text accessibilityRole="alert" className={alert}>
          {status.failed}
        </Text>
      )}
      <Credential
        // The TV's field is drawn anew after a wrong PIN, and takes the remote
        // from the button: one its keyboard gave it back to asked already
        // (#3671).
        key={television ? failures : 0}
        television={television}
        title="PIN de 4 dígitos"
        limit={4}
        secret
        // The face the remote was on is gone as this opens, and a PIN that
        // opened nobody is typed again (#3673).
        preferred={television && status !== 'busy'}
        value={pin}
        change={(value) => {
          if (status !== 'busy') setPin(value.replace(/\D/g, '').slice(0, 4))
        }}
      />
      <Choice
        primary
        busy={status === 'busy'}
        accessibilityLabel={
          status === 'busy' ? PROFILE_MENU.opening : undefined
        }
        onPress={() => {
          setStatus('busy')
          void attempt.submit(unlock, pin, done, (error) => {
            setPin('')
            setStatus({ failed: pinRefusal(error) })
            fail((count) => count + 1)
          })
        }}
      >
        <Text className={primaryLabel}>{PROFILE_MENU.open}</Text>
      </Choice>
      {everyone && typeof status === 'object' && (
        <Choice onPress={everyone}>
          <Text className={label}>{PROFILE_MENU.everyone}</Text>
        </Choice>
      )}
      <Choice onPress={cancel}>
        <Text className={label}>{PROFILE_MENU.back}</Text>
      </Choice>
    </>
  )
}

type RatingStatus =
  | 'idle'
  | 'editing'
  | 'saving'
  | 'saved'
  | 'failed'
  | 'pending'

type RatingsProps = {
  viewers: Profile[]
  save: (ratings: Record<string, number>) => Promise<void | 'pending'>
}

/** Registrar que vi, then each viewer's Nota. `frame` lays it out among
 * other actions: `open` once it is more than its button. */
export function Ratings({
  frame,
  ...props
}: RatingsProps & {
  frame?: (content: ReactNode, open: boolean) => ReactNode
}) {
  const [status, setStatus] = useState<RatingStatus>('idle')
  const steps = <RatingSteps {...props} status={status} setStatus={setStatus} />
  return frame ? frame(steps, status !== 'idle') : steps
}

function RatingSteps({
  viewers,
  save,
  status,
  setStatus,
}: RatingsProps & {
  status: RatingStatus
  setStatus: (status: RatingStatus) => void
}) {
  const [ratings, setRatings] = useState<Record<string, number>>({})
  const [index, setIndex] = useState(0)
  const viewer = viewers[index]
  function advance(rating?: number) {
    if (rating) setRatings({ ...ratings, [viewer.person]: rating })
    setIndex(index + 1)
  }
  if (status === 'pending')
    return (
      <ReadingRow preferred className="mx-[-8px] px-[5px]">
        <Text className={label}>
          Salvo neste aparelho. Sem conflito, o envio é automático quando houver
          conexão.
        </Text>
      </ReadingRow>
    )
  if (status === 'saved')
    return (
      <ReadingRow preferred className="mx-[-8px] px-[5px]">
        <Text className={label}>Assistida sincronizada.</Text>
      </ReadingRow>
    )
  if (status === 'idle')
    return (
      <Choice onPress={() => setStatus('editing')}>
        <Text className={label + ' text-center'}>
          {viewers.length === 1 ? 'Registrar que vi' : 'Registrar que vimos'}
        </Text>
      </Choice>
    )
  if (viewer)
    return (
      <ViewerRating
        key={viewer.person}
        viewer={viewer}
        scale={(title) => (
          <StarScale title={title + ' (opcional)'} focus choose={advance} />
        )}
        skip={(title) => (
          <Choice onPress={() => advance()}>
            <Text className={label}>{title}</Text>
          </Choice>
        )}
      />
    )
  return (
    <>
      {viewers.map(({ person, name }) => (
        <Text key={person} className={label}>
          {name} · {ratings[person] ? starsLabel(ratings[person]) : 'Sem nota'}
        </Text>
      ))}
      {status === 'failed' && (
        <Text className={label}>
          Não foi possível salvar. Confira o acesso da Casa.
        </Text>
      )}
      {status !== 'saving' && (
        <Choice
          onPress={() => {
            setRatings({})
            setIndex(0)
            setStatus('editing')
          }}
        >
          <Text className={label}>Rever notas</Text>
        </Choice>
      )}
      {/* It stays while it saves: the TV's focus is on it (#2884). */}
      <Choice
        preferred
        onPress={() => {
          if (status === 'saving') return
          setStatus('saving')
          void save(ratings).then(
            (result) => setStatus(result ?? 'saved'),
            () => setStatus('failed'),
          )
        }}
      >
        <Text className={label}>
          {status === 'saving' ? 'Salvando…' : 'Salvar'}
        </Text>
      </Choice>
    </>
  )
}

export function WatchTogether({
  unlock,
  profiles,
  viewers,
  apply,
}: {
  unlock: (person: string, pin: string) => Promise<void>
  profiles: Profile[]
  viewers: Profile[]
  apply: (viewers: Profile[]) => void
}) {
  const color = useColors()
  const [draft, setDraft] = useState<Profile[]>()
  const [locked, setLocked] = useState<Profile>()
  function close() {
    setLocked(undefined)
    setDraft(undefined)
  }
  return (
    <View className="px-4">
      <Choice quiet onPress={() => setDraft(viewers)}>
        <View className="flex-row items-center gap-3">
          <Text className="flex-1 text-title-s text-fg" numberOfLines={2}>
            {viewers.map((p) => p.name).join(', ')}
          </Text>
          <Text className={link}>
            {viewers.length > 1 ? 'Editar grupo' : 'Assistir junto'}
          </Text>
        </View>
      </Choice>
      <Dialog open={!!draft} onOpenChange={(open) => open || close()}>
        <DialogContent
          side="bottom"
          overlayClassName="bg-scrim opacity-100"
          className="max-h-[85%] bg-raised"
        >
          <ScrollView className="grow-0" contentContainerClassName="gap-3 p-5">
            {draft &&
              (locked ? (
                <PinPrompt
                  profile={locked}
                  television={false}
                  unlock={unlock}
                  cancel={() => setLocked(undefined)}
                  done={() => {
                    setDraft(
                      (current) =>
                        current &&
                        (current.includes(locked)
                          ? [
                              { ...locked, locked: false },
                              ...current.filter((p) => p !== locked),
                            ]
                          : [...current, { ...locked, locked: false }]),
                    )
                    setLocked(undefined)
                  }}
                />
              ) : (
                <>
                  <SectionTitle>Assistir junto</SectionTitle>
                  <Text className={label}>Quem escolhe</Text>
                  {draft.map((profile) => (
                    <Choice
                      key={profile.person}
                      selected={profile === draft[0]}
                      onPress={() =>
                        profile.locked
                          ? setLocked(profile)
                          : setDraft(chooseViewer(draft, profile))
                      }
                    >
                      <Text className={label}>
                        {profile.name}
                        {profile === draft[0] ? ' · Escolhe' : ''}
                      </Text>
                    </Choice>
                  ))}
                  <Text className={label}>Quem vai assistir?</Text>
                  {profiles
                    .filter((p) => p.person !== draft[0].person)
                    .map((profile) => {
                      const selected = draft.some(
                        (p) => p.person === profile.person,
                      )
                      return (
                        <Choice
                          key={profile.person}
                          selected={selected}
                          onPress={() => {
                            if (selected)
                              setDraft(
                                draft.filter(
                                  (p) => p.person !== profile.person,
                                ),
                              )
                            else if (profile.locked) setLocked(profile)
                            else setDraft([...draft, profile])
                          }}
                        >
                          <Text
                            className={label}
                            style={{
                              color: selected ? color.brandInk : color.fg,
                            }}
                          >
                            {selected ? '✓ ' : ''}
                            {profile.name}
                          </Text>
                        </Choice>
                      )
                    })}
                  <Choice
                    primary
                    onPress={() => {
                      apply(draft)
                      close()
                    }}
                  >
                    <Text className={primaryLabel}>Confirmar</Text>
                  </Choice>
                  <Choice quiet onPress={close}>
                    <Text className={label + ' text-center'}>Cancelar</Text>
                  </Choice>
                </>
              ))}
          </ScrollView>
        </DialogContent>
      </Dialog>
    </View>
  )
}

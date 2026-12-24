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
import { Badge } from './ui/badge'
import { Button } from './ui/button'
import { Dialog, DialogContent } from './ui/dialog'
import { Text as Words } from './ui/text'
import { PageTitle, ReadingRow, SectionTitle } from './page-parts'
import { StarScale } from './star-scale'
import { starsLabel } from './stars'
import { TextField } from './text-field'
import { ink, body, alert } from './cinema'
import {
  BackHandler,
  DeviceEventEmitter,
  ScrollView,
  Text,
  View,
  TVFocusGuideView,
} from 'react-native'
import type { ViewNode } from './native-refs'
import { useViewport } from './viewport-root'
import { HouseholdSignIn, ProfilePicker, ViewerRating } from './screens'
import {
  pinAttempt,
  chooseViewer,
  CHILD_BADGE,
  childDescription,
  type Profile,
} from './client'
import type { LastViewers } from './last-viewers'
import { avatarImage } from './avatars'

/** The person's Avatar where she chose one (#1951), the app's PNG from
 * `origin`, else her initial on a colour. */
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
  // React Native Reusables' Avatar (#2748): the image, else her initial.
  return (
    <Avatar
      alt={profile.name}
      accessible={false}
      className="self-center"
      style={{ width: size, height: size }}
    >
      {image && <AvatarImage source={{ uri: image }} />}
      <AvatarFallback>
        <Text
          className={ink + ' text-center'}
          style={{ fontSize: size / 2, lineHeight: size }}
        >
          {profile.avatar?.initial ?? profile.name.slice(0, 1).toUpperCase()}
        </Text>
      </AvatarFallback>
    </Avatar>
  )
}

/** "Infantil" under a child's name on the picker (#1957): React Native
 * Reusables' Badge (#2748), neutral: the amber is the app's opinion of a
 * film (#2811). */
function ChildBadge() {
  return (
    <Badge accessible={false} variant="secondary">
      <Words>{CHILD_BADGE}</Words>
    </Badge>
  )
}

/** A choice in a grid of them is as tall as the others of its row, one of
 * whose words may take two lines (`ActionCell`). */
export const FillsCell = createContext(false)

export function Choice({
  ref,
  onPress,
  onLongPress,
  onFocus,
  children,
  accessibilityLabel,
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
  preferred?: boolean
  width?: number
}) {
  const fills = useContext(FillsCell)
  return (
    <Button
      ref={ref}
      focusable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={checked === undefined ? 'button' : 'switch'}
      accessibilityState={
        checked === undefined
          ? { selected, expanded, disabled }
          : { checked, disabled }
      }
      hasTVPreferredFocus={preferred}
      disabled={disabled}
      onPress={onPress}
      onLongPress={onLongPress}
      onFocus={onFocus}
      testID={testID}
      variant={choiceVariant({ compact, quiet, card, primary, danger })}
      size={compact ? 'chip' : card ? 'card' : 'default'}
      selected={selected}
      excluded={excluded}
      style={{ width }}
      className={fills ? 'grow' : undefined}
    >
      {children}
    </Button>
  )
}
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
  submit,
}: {
  limit?: number
  title: string
  value: string
  change: (value: string) => void
  secret: boolean
  television: boolean
  preferred?: boolean
  /** The keyboard's Enter sends the form, as a web form's last field does;
   * none, it moves to the next field. */
  submit?: () => void
}) {
  return (
    <TextField
      label={title}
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
  television,
}: {
  backToPicker?: boolean
  profile: Pick<Profile, 'person' | 'name'>
  unlock: (person: string, pin: string) => Promise<void>
  done: () => void
  cancel: () => void
  television: boolean
}) {
  const attempt = useMemo(() => pinAttempt(profile.person), [profile.person])
  useEffect(() => attempt.cancel, [attempt])
  const [pin, setPin] = useState('')
  const [status, setStatus] = useState<'idle' | 'failed' | 'busy'>('idle')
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
      <PageTitle>PIN de {profile.name}</PageTitle>
      {status === 'failed' && (
        <Text accessibilityRole="alert" className={alert}>
          Confira o PIN ou tente de novo em um minuto.
        </Text>
      )}
      <Credential
        television={television}
        title="PIN de 4 dígitos"
        limit={4}
        secret
        value={pin}
        change={(value) => setPin(value.replace(/\D/g, '').slice(0, 4))}
      />
      {status !== 'busy' && (
        <>
          <Choice
            primary
            onPress={() => {
              setPin('')
              setStatus('busy')
              void attempt.submit(unlock, pin, done, () => setStatus('failed'))
            }}
          >
            <Text className={primaryLabel}>Desbloquear</Text>
          </Choice>
          <Choice onPress={cancel}>
            <Text className={label}>Cancelar</Text>
          </Choice>
        </>
      )}
    </>
  )
}

const CONTINUE = 'viewers/continue'

/** Back closes the choice of a group, not the app (#2884). */
function LeavesGroup({ leave }: { leave: () => void }) {
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', () => {
      leave()
      return true
    })
    return () => listener.remove()
  }, [leave])
  return null
}

export function Viewers({
  unlock,
  television,
  origin,
  profiles,
  last,
  pinProfile,
  choose,
  reveal,
}: {
  unlock: (person: string, pin: string) => Promise<void>
  television: boolean
  /** The app's address, where the Avatars are (#1951). */
  origin: string
  profiles: Profile[]
  last?: LastViewers
  pinProfile?: Profile
  choose: (viewers: Profile[], chooser: Profile) => void
  // Scrolls the page to its end. On a TV, the native focus scroll leaves the
  // focused Continuar flush with the screen's edge, outside the safe area.
  reveal?: () => void
}) {
  const color = useColors()
  useEffect(() => {
    if (!television || !reveal) return
    const sub = DeviceEventEmitter.addListener('FinderFocus', (key: string) => {
      if (key === CONTINUE) reveal()
    })
    return () => sub.remove()
  }, [television, reveal])
  const [pending, setPending] = useState<
    | {
        viewers: Profile[]
        chooser: Profile
      }
    | undefined
  >(() =>
    pinProfile ? { viewers: [pinProfile], chooser: pinProfile } : undefined,
  )
  const { width, fontScale } = useViewport()
  const locked = pending?.viewers.find((p) => p.locked)
  function start(viewers: Profile[], chooser: Profile) {
    if (viewers.some((p) => p.locked)) setPending({ viewers, chooser })
    else
      choose(
        viewers,
        viewers.find((p) => p.person === chooser.person) ?? chooser,
      )
  }
  if (locked && pending)
    return (
      <PinPrompt
        key={locked.person}
        backToPicker
        profile={locked}
        unlock={unlock}
        television={television}
        cancel={() => setPending(undefined)}
        done={() =>
          start(
            pending.viewers.map((p) =>
              p === locked ? { ...p, locked: false } : p,
            ),
            pending.chooser,
          )
        }
      />
    )

  return (
    <ProfilePicker
      profiles={profiles}
      last={last}
      actor={(profile, title, active, select) => (
        <Choice
          key={profile.person}
          accessibilityLabel={title}
          selected={active}
          onPress={select}
          compact
        >
          <View className="flex-row items-center gap-2">
            <ProfileAvatar profile={profile} size={32} origin={origin} />
            <Text className={label}>
              {active ? '✓ ' : ''}
              {profile.name}
            </Text>
          </View>
        </Choice>
      )}
      row={(choices, title) => (
        // Who chooses goes on its title's line, so the TV's first screen
        // holds Continuar.
        <View
          className={
            'flex-row flex-wrap gap-3' + (title ? ' items-center' : '')
          }
        >
          {title && <SectionTitle>{title}</SectionTitle>}
          {choices}
        </View>
      )}
      choice={(profile, { selected, chooser, preferred, toggle }) => (
        <Choice
          key={profile.person}
          width={
            television
              ? 136
              : Math.min(152, Math.max(105 * fontScale, (width - 66) / 3))
          }
          selected={selected ?? preferred}
          accessibilityLabel={
            profile.name +
            childDescription(profile) +
            (profile.locked ? ', protegido por PIN' : '') +
            (chooser ? ', escolhe o título' : '')
          }
          preferred={preferred}
          onPress={
            selected === undefined ? () => start([profile], profile) : toggle
          }
        >
          <ProfileAvatar profile={profile} size={56} origin={origin} />
          <Text
            numberOfLines={2}
            className={label}
            style={{ textAlign: 'center' }}
          >
            {profile.name}
            {profile.locked ? ' · PIN' : ''}
          </Text>
          {profile.child && <ChildBadge />}
          {selected !== undefined && (
            <Text
              className={body}
              style={{
                fontSize: 14,
                textAlign: 'center',
                color: selected ? color.brandInk : color.fg2,
              }}
            >
              {chooser ? 'Escolhe' : selected ? '✓ Junto' : 'Incluir'}
            </Text>
          )}
        </Choice>
      )}
      hint={(text) => (
        <Text accessibilityLiveRegion="polite" className={body}>
          {text}
        </Text>
      )}
      mode={(title, toggle, group) => (
        <Choice onPress={toggle}>
          {group && <LeavesGroup leave={toggle} />}
          <Text className={label}>{title}</Text>
        </Choice>
      )}
      submit={(title, group, chooser, preferred) => (
        <Choice
          primary
          preferred={preferred}
          testID={CONTINUE}
          onPress={() => start(group, chooser)}
        >
          <Text className={primaryLabel}>{title}</Text>
        </Choice>
      )}
    />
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

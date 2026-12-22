import {
  useCallback,
  useMemo,
  useEffect,
  useState,
  type ReactNode,
  type Ref,
} from 'react'
import { useColors } from './palette'
import { theme } from './theme'
import { ink, body, heading, alert } from './cinema'
import {
  BackHandler,
  DeviceEventEmitter,
  Image,
  Modal,
  Pressable,
  ScrollView,
  Text,
  TextInput,
  View,
} from 'react-native'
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
  const round = { width: size, height: size, borderRadius: size / 2 }
  const image = avatarImage(profile.avatar?.id, 'png', origin)
  if (image)
    return (
      <Image
        accessible={false}
        source={{ uri: image }}
        style={{ ...round, alignSelf: 'center' }}
      />
    )
  return (
    <Text
      accessible={false}
      className={ink}
      style={{
        ...round,
        alignSelf: 'center',
        textAlign: 'center',
        fontSize: size / 2,
        lineHeight: size,
        backgroundColor: theme.color.lifted,
      }}
    >
      {profile.avatar?.initial ?? profile.name.slice(0, 1).toUpperCase()}
    </Text>
  )
}

/** "Infantil" under a child's name on the picker (#1957). */
function ChildBadge() {
  return (
    <Text
      accessible={false}
      style={{
        ...theme.text.overline,
        alignSelf: 'center',
        paddingHorizontal: theme.radius.sm,
        paddingVertical: 2,
        borderRadius: theme.radius.sm,
        overflow: 'hidden',
        color: theme.color.onMark,
        backgroundColor: theme.color.mark,
      }}
    >
      {CHILD_BADGE}
    </Text>
  )
}

/** The site's classes for a choice, on the phone and the TV (#2150): only
 * focus draws a ring; a selected choice is filled (#2101), so the chosen
 * quality never reads as the focused one. */
function choiceClass(kind: {
  compact: boolean
  excluded?: boolean
  selected?: boolean
  quiet: boolean
  card: boolean
  primary: boolean
}) {
  const fill = kind.excluded
    ? 'bg-excluded'
    : kind.primary
      ? 'bg-brand active:opacity-82'
      : kind.selected
        ? 'bg-brand-tint'
        : kind.quiet || kind.card
          ? 'bg-transparent'
          : 'bg-sunken'
  return [
    kind.compact
      ? 'min-h-12 min-w-12 max-w-full justify-center rounded-full border-[3px] border-transparent'
      : 'min-h-[50px] min-w-12 max-w-full justify-center gap-2 rounded-md border-[3px] border-transparent',
    kind.compact
      ? 'px-3 py-1'
      : kind.card
        ? 'p-[3px]'
        : kind.quiet
          ? 'px-1.5 py-2.5'
          : 'px-3.5 py-2.5',
    kind.excluded ? 'focus:border-brand' : 'focus:border-fg',
    fill,
    kind.excluded || kind.primary ? '' : 'focus:bg-lifted active:bg-lifted',
  ].join(' ')
}

export function Choice({
  ref,
  onPress,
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
  preferred = false,
  restore = false,
  width,
  testID,
}: {
  onPress: () => void
  ref?: Ref<View>
  // The tag Android TV focus reports in FinderFocus (MainActivity).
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
  preferred?: boolean
  restore?: boolean
  width?: number
}) {
  const focus = useCallback(
    (node: View | null) => {
      node?.focus()
      if (typeof ref === 'function') return ref(node)
      if (ref) ref.current = node
    },
    [ref],
  )
  return (
    <Pressable
      ref={restore ? focus : ref}
      focusable
      accessibilityLabel={accessibilityLabel}
      accessibilityRole={checked === undefined ? 'button' : 'switch'}
      accessibilityState={
        checked === undefined ? { selected, expanded } : { checked }
      }
      hasTVPreferredFocus={preferred}
      onPress={onPress}
      testID={testID}
      className={choiceClass({
        compact,
        excluded,
        selected,
        quiet,
        card,
        primary,
      })}
      style={{ width }}
    >
      {children}
    </Pressable>
  )
}
export const label = 'text-title-s text-fg'
/** The words on the brand red, which stays dark in the light palette. */
export const onBrandLabel = 'text-title-s text-on-brand'
/** A quiet choice's words that leave or go back (Sair, Voltar). */
export const link = 'text-title-s text-brand-ink'
export function Credential({
  limit,
  title,
  value,
  change,
  secret,
  television,
  submit,
}: {
  limit?: number
  title: string
  value: string
  change: (value: string) => void
  secret: boolean
  television: boolean
  /** The keyboard's Enter sends the form, as a web form's last field does;
   * none, it moves to the next field. */
  submit?: () => void
}) {
  const [editing, setEditing] = useState(false)
  if (television && !editing)
    return (
      <Choice preferred={!secret && !value} onPress={() => setEditing(true)}>
        <Text className={label}>
          {value ? (secret ? '••••••••' : value) : title}
        </Text>
      </Choice>
    )
  return (
    <TextInput
      accessibilityLabel={title}
      placeholder={title}
      placeholderTextColorClassName="accent-fg-2"
      autoFocus={television}
      secureTextEntry={secret}
      keyboardType={limit === 4 ? 'number-pad' : 'default'}
      selectionColorClassName="accent-brand-ink"
      autoCapitalize="none"
      autoCorrect={false}
      maxLength={limit ?? (secret ? 128 : 48)}
      value={value}
      onChangeText={change}
      returnKeyType={submit ? 'go' : undefined}
      onSubmitEditing={submit}
      onBlur={() => setEditing(false)}
      className={label + ' bg-sunken border-line-strong'}
      style={{
        minHeight: 52,
        padding: 12,
        borderWidth: 1,
        borderRadius: theme.radius.md,
        alignSelf: 'stretch',
      }}
    />
  )
}

export function Login({
  editing,
  television,
  signIn,
  refused,
  pair,
}: {
  television: boolean
  editing: (active: boolean) => void
  signIn: (identifier: string, password: string) => void
  refused?: boolean
  pair: () => void
}) {
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  useEffect(() => {
    editing(Boolean(identifier || password))
    return () => editing(false)
  }, [editing, identifier, password])
  return (
    <>
      <Text accessibilityRole="header" className={heading}>
        Acesso da Casa
      </Text>
      <Text className={body}>
        {television
          ? 'Use a senha da Casa ou leia o QR com o celular.'
          : 'Use a senha da Casa ou entre pelo navegador.'}
      </Text>
      {refused && (
        <Text accessibilityRole="alert" className={alert}>
          Confira o identificador e a senha da Casa.
        </Text>
      )}
      <HouseholdSignIn
        setting={false}
        field={(name, title) => (
          <Credential
            key={name}
            television={television}
            title={title}
            secret={name === 'senha'}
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
          <Choice primary onPress={() => signIn(identifier, password)}>
            <Text className={onBrandLabel}>{title}</Text>
          </Choice>
        )}
      />
      <Choice onPress={pair}>
        <Text className={label}>
          {television ? 'Entrar com QR' : 'Entrar pelo navegador'}
        </Text>
      </Choice>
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
      <Text accessibilityRole="header" className={heading}>
        PIN de {profile.name}
      </Text>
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
            <Text className={onBrandLabel}>Desbloquear</Text>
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
          <ProfileAvatar profile={profile} size={32} origin={origin} />
          <Text className={label}>
            {active ? '✓ ' : ''}
            {profile.name}
          </Text>
        </Choice>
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
            (chooser ? ', escolhe o filme' : '')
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
      mode={(title, toggle) => (
        <Choice quiet onPress={toggle}>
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
          <Text className={onBrandLabel}>{title}</Text>
        </Choice>
      )}
    />
  )
}

export function Ratings({
  viewers,
  save,
}: {
  viewers: Profile[]
  save: (ratings: Record<string, number>) => Promise<void | 'pending'>
}) {
  const [status, setStatus] = useState<
    'idle' | 'editing' | 'saving' | 'saved' | 'failed' | 'pending'
  >('idle')
  const [ratings, setRatings] = useState<Record<string, number>>({})
  const [index, setIndex] = useState(0)
  const viewer = viewers[index]
  function advance(rating?: number) {
    if (rating) setRatings({ ...ratings, [viewer.person]: rating })
    setIndex(index + 1)
  }
  if (status === 'pending')
    return (
      <Text className={label}>
        Salvo neste aparelho. Sem conflito, o envio é automático quando houver
        conexão.
      </Text>
    )
  if (status === 'saved')
    return <Text className={label}>Assistida sincronizada.</Text>
  if (status === 'idle')
    return (
      <Choice onPress={() => setStatus('editing')}>
        <Text className={label}>
          {viewers.length === 1
            ? 'Registrar que assisti'
            : 'Registrar que assistimos'}
        </Text>
      </Choice>
    )
  if (viewer)
    return (
      <ViewerRating
        key={viewer.person}
        viewer={viewer}
        scale={(title) => (
          <View style={{ gap: 8 }}>
            <Text className={label}>{title} (opcional)</Text>
            <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
              {Array.from({ length: 10 }, (_, i) => (
                <Choice
                  key={i}
                  accessibilityLabel={'Nota ' + (i + 1)}
                  preferred={i === 0}
                  onPress={() => advance(i + 1)}
                >
                  <Text className={label}>{i + 1}</Text>
                </Choice>
              ))}
            </View>
          </View>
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
          {name} · {ratings[person] ?? 'Sem nota'}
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
      {status !== 'saving' && (
        <Choice
          primary
          onPress={() => {
            setStatus('saving')
            void save(ratings).then(
              (result) => setStatus(result ?? 'saved'),
              () => setStatus('failed'),
            )
          }}
        >
          <Text className={onBrandLabel}>Salvar</Text>
        </Choice>
      )}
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
      {draft && (
        <Modal transparent animationType="slide" onRequestClose={close}>
          <View className="flex-1 justify-end bg-scrim">
            <ScrollView
              className="max-h-[84%] rounded-t-[24px] bg-canvas"
              contentContainerClassName="gap-3 p-5"
            >
              {locked ? (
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
                  <Text accessibilityRole="header" className={heading}>
                    Assistir junto
                  </Text>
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
                              color: selected
                                ? theme.color.brandInk
                                : theme.color.fg,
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
                    <Text className={onBrandLabel}>Confirmar</Text>
                  </Choice>
                  <Choice quiet onPress={close}>
                    <Text className={link}>Cancelar</Text>
                  </Choice>
                </>
              )}
            </ScrollView>
          </View>
        </Modal>
      )}
    </View>
  )
}

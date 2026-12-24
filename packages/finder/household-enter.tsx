// Entrar na Casa on the phone (#3206, spec #3166, D31), as on the site
// (`household-access.tsx`): the identifier, the password behind Mostrar and a
// link and a QR that enter with nothing to type. Only for a Dono in her own
// profile, with her own Conta. Each secret is asked for when she taps, and is
// gone when she leaves.
import { useEffect, useEffectEvent, useState, type ReactNode } from 'react'
import { AppState, Platform, Share, View } from 'react-native'
import { Image } from './image'
import { Choice } from './access'
import type { AccessStatus } from './administration'
import type { DrawnLink, EnterSource } from './household-enter-source'
import { ENTER_WORDS as WORDS } from './household-page'
import { ListRow, RowGroup, SectionTitle } from './page-parts'
import { useSecretOnScreen } from './secret-on-screen'
import { Failed } from './social-parts'
import { Text } from './ui/text'

type Props = {
  source: EnterSource
  /** The Casa's name, which goes with the link. */
  name: string
  /** Mudar and Criar: they ask a Dono's approval, as every change. */
  change: () => void
  /** What anyone else sees, for when her Conta does not open it. */
  otherwise: ReactNode
}

export function HouseholdEnter({ source, name, change, otherwise }: Props) {
  const [access, setAccess] = useState<
    AccessStatus | null | 'reading' | 'closed'
  >('reading')
  const read = useEffectEvent((shown: () => boolean) => {
    source.access().then(
      (found) => shown() && setAccess(found),
      () => shown() && setAccess('closed'),
    )
  })
  useEffect(() => {
    let here = true
    read(() => here)
    return () => {
      here = false
    }
  }, [])
  if (access === 'closed') return otherwise
  return (
    <>
      <SectionTitle>{WORDS.title}</SectionTitle>
      {access === 'reading' ? (
        <View
          accessibilityState={{ busy: true }}
          className="h-[180px] rounded-md bg-sunken"
        />
      ) : access ? (
        <Entrance source={source} name={name} change={change} access={access} />
      ) : (
        <>
          <Text className="text-body-m text-fg-2">{WORDS.none}</Text>
          <RowGroup>
            <ListRow title={WORDS.create} onPress={change} />
          </RowGroup>
        </>
      )}
    </>
  )
}

function Entrance({
  source,
  name,
  change,
  access: { identifier, linkUntil, password },
}: Omit<Props, 'otherwise'> & { access: AccessStatus }) {
  const readable = password === true
  return (
    <View className="gap-3">
      <RowGroup>
        {identifier && (
          <Row label={WORDS.identifier} value={identifier}>
            <Copy
              label={WORDS.copy}
              text={async () => identifier}
              copy={source.copy}
            />
          </Row>
        )}
        <Password source={source} readable={readable} />
        <ListRow title={WORDS.change} onPress={change} />
      </RowGroup>
      <HouseholdLink
        source={source}
        name={name}
        until={linkUntil}
        both={readable && !!identifier}
      />
    </View>
  )
}

function Row({
  label,
  value,
  children,
}: {
  label: string
  value: string
  children?: ReactNode
}) {
  return (
    <View className="flex-row items-center gap-3 py-1.5 pr-1 pl-4">
      <View className="flex-1 gap-0.5">
        <Text className="text-caption text-fg-2">{label}</Text>
        <Text>{value}</Text>
      </View>
      {children}
    </View>
  )
}

const away = () => AppState.currentState !== 'active'

/** The phone put down, or another app over this one: a secret is hidden
 * again. */
function useAway(hide: () => void) {
  const left = useEffectEvent(hide)
  useEffect(() => {
    const listener = AppState.addEventListener('change', (state) => {
      if (state !== 'active') left()
    })
    return () => listener.remove()
  }, [])
}

/** The password behind Mostrar, or that it has to be saved again. */
function Password({
  source,
  readable,
}: {
  source: EnterSource
  readable: boolean
}) {
  const [shown, setShown] = useState<string | null>(null)
  const [state, setState] = useState<'ready' | 'busy' | 'failed'>('ready')
  // From before it comes, so no picture of the app is ahead of it.
  useSecretOnScreen(shown !== null || state === 'busy' ? 'password' : null)
  useAway(() => setShown(null))
  if (!readable) return <Row label={WORDS.password} value={WORDS.again} />
  const show = async () => {
    if (state === 'busy') return
    setState('busy')
    const found = await source.password().catch(() => null)
    setShown(away() ? null : (found?.password ?? null))
    setState(found ? 'ready' : 'failed')
  }
  const word = shown === null ? WORDS.show : WORDS.hide
  return (
    <>
      <Row label={WORDS.password} value={shown ?? '••••••••'}>
        <Choice
          quiet
          accessibilityLabel={`${word} ${WORDS.password.toLowerCase()}`}
          onPress={() => (shown === null ? void show() : setShown(null))}
        >
          <Text>{word}</Text>
        </Choice>
      </Row>
      {state === 'failed' && (
        <View className="px-4 pb-3">
          <Failed>{WORDS.failed}</Failed>
        </View>
      )}
    </>
  )
}

function Copy({
  label,
  text,
  copy,
}: {
  label: string
  /** What to copy, which may still have to be asked for. */
  text: () => Promise<string>
  copy: EnterSource['copy']
}) {
  const [state, setState] = useState<'ready' | 'copied' | 'failed'>('ready')
  const press = () =>
    void text()
      .then(copy)
      .then(
        () => setState('copied'),
        () => setState('failed'),
      )
  return (
    <>
      <Choice quiet onPress={press}>
        <Text accessibilityLiveRegion="polite">
          {state === 'copied' ? WORDS.copied : label}
        </Text>
      </Choice>
      {state === 'failed' && <Failed>{WORDS.failed}</Failed>}
    </>
  )
}

/** The link while it is on screen, and what she asks about it; `until`, the
 * day the page opened with. */
function useHouseholdLink(source: EnterSource, until: string | undefined) {
  const [link, setLink] = useState<DrawnLink | null>(null)
  const [state, setState] = useState<'ready' | 'busy' | 'failed' | 'cancelled'>(
    'ready',
  )
  const [kept, setKept] = useState(until)
  useSecretOnScreen(link && 'link')
  useAway(() => setLink(null))
  async function run(work: () => Promise<typeof state>) {
    if (state === 'busy') return
    setState('busy')
    setState(await work().catch(() => 'failed' as const))
  }
  const share = () =>
    run(async () => {
      const made = await source.share()
      setKept(made.until)
      if (!away()) setLink(made)
      return 'ready'
    })
  const cancel = () =>
    run(async () => {
      await source.cancel()
      setLink(null)
      setKept(undefined)
      return 'cancelled'
    })
  return { link, state, kept, share, cancel }
}

/** Compartilhar: the Link da Casa and its QR, once she asks for them. */
function HouseholdLink({
  source,
  name,
  until,
  both,
}: {
  source: EnterSource
  name: string
  until: string | undefined
  /** The identifier and the password may be copied together. */
  both: boolean
}) {
  const { link, state, kept, share, cancel } = useHouseholdLink(source, until)
  const status =
    state === 'cancelled'
      ? WORDS.cancelled
      : state === 'ready' && !link && kept
        ? WORDS.linkOn(kept)
        : null
  const cancelButton = (
    <Choice danger onPress={() => void cancel()}>
      <Text>{WORDS.cancel}</Text>
    </Choice>
  )
  return (
    <>
      {link ? (
        <View className="gap-3 rounded-md border border-line bg-raised p-4">
          <Text className="text-body-m text-fg-2">
            {WORDS.linkLead(link.until)}
          </Text>
          <LinkQr qr={link.qr} />
          <Choice
            primary
            onPress={() =>
              void Share.share({
                message: `${WORDS.shareText(name)} ${link.url}`,
              }).catch(() => undefined)
            }
          >
            <Text>{WORDS.share}</Text>
          </Choice>
          {both && (
            <Copy
              label={WORDS.copyBoth}
              copy={source.copy}
              text={async () => {
                const { identifier, password } = await source.password()
                if (!identifier) throw new Error('nothing to copy')
                return WORDS.both(identifier, password)
              }}
            />
          )}
          {cancelButton}
        </View>
      ) : (
        <View className="flex-row flex-wrap gap-2">
          <Choice onPress={() => void share()}>
            <Text>{WORDS.share}</Text>
          </Choice>
          {kept && cancelButton}
        </View>
      )}
      {status && (
        <Text
          accessibilityLiveRegion="polite"
          className="text-caption text-fg-2"
        >
          {status}
        </Text>
      )}
      {state === 'failed' && <Failed>{WORDS.failed}</Failed>}
    </>
  )
}

/** Blank while the app is not the one in front: Recents draws the live page, not
 * the picture `SecretScreen.kt` keeps the link out of (#3202). */
export function LinkQr({ qr }: { qr: string }) {
  const [front, setFront] = useState(true)
  useEffect(() => {
    // Only Android tells these two.
    if (Platform.OS !== 'android') return
    const listeners = [
      AppState.addEventListener('blur', () => setFront(false)),
      AppState.addEventListener('focus', () => setFront(true)),
    ]
    return () => {
      for (const listener of listeners) listener.remove()
    }
  }, [])
  return (
    <View className="h-[240px] w-[240px] self-center overflow-hidden rounded-md bg-raised">
      {front && (
        <Image
          source={{ uri: qr }}
          accessible
          accessibilityLabel={WORDS.linkImage}
          className="h-full w-full"
        />
      )}
    </View>
  )
}

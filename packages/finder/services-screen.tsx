// Serviços conectados on the phone (#4231): the site's `/servicos` (`service-page.tsx`), with the same words, states and order,
// as her own Conta. A service with a page of its own is connected on the site, which opens signed in and leads back here; one that
// takes her password has the fields here, which forget it as they send it.
import { SERVICE_NAMES, type ServiceId } from '@filmes/engine/service-ids'
import {
  useCallback,
  useEffect,
  useRef,
  useState,
  type ReactNode,
  type Ref,
} from 'react'
import { AccessibilityInfo, AppState, Platform, View } from 'react-native'
import { Choice, Credential } from './access'
import { shortDateTime as at } from './dates'
import type { ViewNode } from './native-refs'
import { NotOpened } from './not-opened'
import { BackLink, ListRow, PageTitle, SectionTitle } from './page-parts'
import type { PersonalClient } from './personal'
import { ask } from './question'
import { useSecretOnScreen } from './secret-on-screen'
import {
  appServiceErrorWords,
  APP_SERVICES_WORDS as APP,
  CONSENTS,
  isBusy,
  isConnectable,
  serviceErrorOf,
  SERVICES_WORDS as COPY,
  shownServices,
  takesFile,
  waitingWords,
  type AppServiceError,
  type AppServices,
  type AppServiceView,
  type AskedView,
  type Consent,
  type ServiceAct,
  type ServiceNotice,
  type WaitingView,
} from './service-connections'
import { Checkbox } from './ui/checkbox'
import { Text } from './ui/text'

/** How often the page looks again while something of hers goes on, as the
 * site's. */
const AGAIN_MS = 4000

export type ServicesAccount = Pick<
  PersonalClient,
  'access' | 'services' | 'serviceAct'
>

type Shown =
  | { state: 'busy' }
  | { state: 'failed' }
  /** Nobody, or someone else, is signed in on this phone. */
  | { state: 'out' }
  | { state: 'open'; page: AppServices }

/** Her services as they are now, if this phone is hers. The device reports a
 * read that failed; the page says only that it did not open. */
const look = async (
  account: ServicesAccount,
  person: string,
): Promise<Shown> => {
  try {
    const { signedIn, person: hers } = await account.access()
    if (!signedIn || (hers !== undefined && hers !== person))
      return { state: 'out' }
    return { state: 'open', page: await account.services() }
  } catch (error) {
    return { state: serviceErrorOf(error) === 'conta' ? 'out' : 'failed' }
  }
}

/** What the last step did, said in its service's panel. */
type Said = { service: ServiceId } & (
  | { notice: ServiceNotice }
  /** `form`: of the login typed here, said by its button. */
  | { error: AppServiceError; form: boolean }
)

type Links = {
  /** The page of a service on the site. */
  openSite: (service: ServiceId) => Promise<void>
  /** Importar, for the file of MyAnimeList; `have`: she has it already, and its
   * site stays closed (#5146). */
  importList: (have: boolean) => void
  openUrl: (url: string) => void
  openTitle: (title: string, show: boolean) => void
  find: (name: string) => void
}

type Run = (service: ServiceId, act: ServiceAct) => Promise<boolean>

export function ServicesScreen({
  account,
  person,
  back,
  toAccount,
  front = true,
  ...links
}: Links & {
  account: ServicesAccount
  /** Whose profile is open: only her own Conta opens this. */
  person: string
  back: () => void
  toAccount: () => void
  /** Whether she is on it: a page over it leaves it mounted (#2755), and what
   * she typed of a password goes as she leaves. */
  front?: boolean
}) {
  const [shown, setShown] = useState<Shown>({ state: 'busy' })
  const [said, setSaid] = useState<Said>()
  const [doing, setDoing] = useState<ServiceId>()
  const read = useCallback(
    () =>
      look(account, person).then((next) =>
        setShown((now) =>
          // What she sees stays, until the next answer.
          next.state === 'failed' && now.state === 'open' ? now : next,
        ),
      ),
    [account, person],
  )
  useEffect(() => {
    void read()
    // She comes back from the browser, where she may have connected one.
    const active = AppState.addEventListener('change', (state) => {
      if (state === 'active') void read()
    })
    return () => active.remove()
  }, [read])
  const busy = shown.state === 'open' && shown.page.services.some(isBusy)
  useEffect(() => {
    if (!busy) return
    const timer = setInterval(() => {
      if (AppState.currentState === 'active') void read()
    }, AGAIN_MS)
    return () => clearInterval(timer)
  }, [busy, read])

  const run: Run = async (service, act) => {
    if (doing) return false
    setDoing(service)
    setSaid(undefined)
    const done = await account
      .serviceAct(service, act)
      .catch((error: unknown) => serviceErrorOf(error))
    setDoing(undefined)
    if (typeof done === 'string') {
      setSaid({ service, error: done, form: act.action === 'entrar' })
      // It may have gone through with only the answer lost.
      void read()
      return false
    }
    setShown({ state: 'open', page: done.page })
    if (done.notice) setSaid({ service, notice: done.notice })
    return true
  }

  const header = (
    <>
      <BackLink label="Ajustes" onPress={back} />
      {shown.state !== 'failed' && <PageTitle>{COPY.title}</PageTitle>}
    </>
  )
  if (shown.state === 'busy') return header
  if (shown.state === 'failed')
    return (
      <>
        {header}
        <NotOpened again={() => void read()} />
      </>
    )
  if (shown.state === 'out')
    return (
      <>
        {header}
        <Text className="text-body-m text-fg-2">{APP.login}</Text>
        <Choice primary onPress={toAccount}>
          <Text>{APP.toAccount}</Text>
        </Choice>
      </>
    )
  const { child, services: all } = shown.page
  const { shown: services, newer } = shownServices(all)
  const used = services.filter(({ way }) => way !== 'file')
  const writes = used.find(({ way }) => way === 'write')
  const lead = !writes
    ? COPY.lead
    : used.some(({ way }) => way === 'both')
      ? COPY.leadBut(SERVICE_NAMES[writes.service])
      : COPY.leadWrite
  return (
    <>
      {header}
      <Text className="text-body-m text-fg-2">{child ? COPY.child : lead}</Text>
      {services.map((view) => (
        <Panel
          key={view.service}
          view={view}
          child={child}
          busy={doing !== undefined}
          run={run}
          said={said?.service === view.service ? said : undefined}
          front={front}
          links={links}
        />
      ))}
      {newer && <Text className="text-body-m">{APP.newer}</Text>}
      {used.length > 0 && (
        <Text className="text-caption text-fg-2">
          {COPY.notEndorsed(used.map(({ service }) => SERVICE_NAMES[service]))}
        </Text>
      )}
    </>
  )
}

/** Something she has to see before she goes on, read out as it shows. */
function Told({
  children,
  alert = false,
}: {
  children: ReactNode
  alert?: boolean
}) {
  return (
    <Text
      accessibilityRole={alert ? 'alert' : undefined}
      accessibilityLiveRegion={alert ? undefined : 'polite'}
      className="rounded-md bg-sunken p-3 text-body-m"
    >
      {children}
    </Text>
  )
}

const quiet = 'text-body-m text-fg-2'

function Panel({
  view,
  child,
  busy,
  run,
  said,
  front,
  links,
}: {
  view: AppServiceView
  child: boolean
  busy: boolean
  run: Run
  said: Said | undefined
  front: boolean
  links: Links
}) {
  const { service, way, connected, remains, waiting, undo } = view
  const name = SERVICE_NAMES[service]
  const act = (step: ServiceAct) => void run(service, step)
  const connecting = {
    view,
    busy,
    run,
    front,
    links,
    refused: said && 'error' in said && said.form ? said.error : undefined,
  }
  return (
    <View className="gap-3 rounded-md border border-line bg-raised p-3">
      <View className="flex-row items-center gap-3">
        <View className="flex-1">
          <SectionTitle>{name}</SectionTitle>
        </View>
        {(connected || way === 'file') && (
          <Text className={quiet}>
            {connected ? COPY.connected : COPY.onlyFile}
          </Text>
        )}
      </View>
      {said && 'error' in said && !said.form && (
        <Told alert>{appServiceErrorWords(said.error, name)}</Told>
      )}
      {said &&
        'notice' in said &&
        // The panel says what it left there.
        !(said.notice === 'desfeito' && undo?.stayed) && (
          <Told>{COPY.notices[said.notice]}</Told>
        )}
      {connected && !child && way !== 'file' && (
        <Connected
          view={view}
          way={way}
          busy={busy}
          act={act}
          openUrl={links.openUrl}
        >
          <Connect {...connecting} label={COPY.again(name)} />
        </Connected>
      )}
      {remains && (
        <Told>
          {way === 'write' ? COPY.remainsWrite(name) : COPY.remains(name)}
        </Told>
      )}
      {!connected && !child && isConnectable(service) && way !== 'file' && (
        <>
          <Text className="text-body-m">{COPY.offer(service)}</Text>
          <Connect
            {...connecting}
            label={COPY.connect(name)}
            // Its file waits for the connection, so this is the first button.
            lead={way === 'write'}
          />
        </>
      )}
      {/* After the way to connect again (#5146). */}
      {remains && (
        <Choice disabled={busy} onPress={() => act({ action: 'desconectar' })}>
          <Text>{way === 'write' ? COPY.eraseWrite : COPY.erase(name)}</Text>
        </Choice>
      )}
      {takesFile(view) && !child && (
        <FileWay view={view} open={links.importList} />
      )}
      {waiting.length > 0 && (
        <Waiting view={view} busy={busy} act={act} links={links} />
      )}
      {connected && (
        <Leave
          view={view}
          busy={busy}
          child={child}
          leave={() => act({ action: 'desconectar' })}
        />
      )}
    </View>
  )
}

function Leave({
  view: { service, undo },
  child,
  busy,
  leave,
}: {
  view: AppServiceView
  child: boolean
  busy: boolean
  leave: () => void
}) {
  const name = SERVICE_NAMES[service]
  const consent: Consent | null = isConnectable(service)
    ? CONSENTS[service]
    : null
  return (
    <View className="gap-2">
      {undo && undo.changes > 0 && (
        <Text className="text-body-m">{COPY.undoEnds(name)}</Text>
      )}
      {consent?.differs && !child && (
        <Text className="text-caption text-fg-2">{consent.differs}</Text>
      )}
      <Choice disabled={busy} onPress={leave}>
        <Text>{COPY.disconnect(name)}</Text>
      </Choice>
      {consent && (
        <Text className="text-caption text-fg-2">{consent.leaving}</Text>
      )}
    </View>
  )
}

function Connected({
  view,
  way,
  busy,
  act,
  openUrl,
  children,
}: {
  view: AppServiceView
  way: 'both' | 'write'
  busy: boolean
  act: (step: ServiceAct) => void
  openUrl: Links['openUrl']
  /** The way to connect again, over the access that ends soon. */
  children: ReactNode
}) {
  const { service, titles, own, counted, syncing, syncedAt, failed } = view
  const { waitUntil, slow, endsAt, endsSoon, stopped, undo, sends } = view
  const name = SERVICE_NAMES[service]
  // While it waits for her or undoes, there is nothing to sync.
  const still = stopped !== null || undo?.running === true
  return (
    <>
      <View accessibilityLiveRegion="polite" className="gap-1">
        <Text className="text-body-m">
          {syncing && !still
            ? COPY.syncing[way]
            : syncedAt === null
              ? COPY.never[way]
              : COPY.last[way](at(syncedAt))}
        </Text>
        {titles > 0 && (
          <Text className="text-body-m">{COPY.brought(titles, name)}</Text>
        )}
        {sends && sends.left > 0 && (
          <Text className="text-body-m">{COPY.sends.left(sends.left)}</Text>
        )}
        {own > 0 && <Text className={quiet}>{COPY.own(own)}</Text>}
        {counted > 0 && (
          <Text className={quiet}>{COPY.counted(counted, name)}</Text>
        )}
      </View>
      {sends?.needsFile && <Told>{COPY.sends.needsFile(name)}</Told>}
      {stopped && (
        <Stopped name={name} stopped={stopped} busy={busy} act={act} />
      )}
      {endsAt !== null && !endsSoon && (
        <Text className={quiet}>{COPY.endsAt(name, at(endsAt))}</Text>
      )}
      {endsAt !== null && endsSoon && isConnectable(service) && (
        <>
          <Told alert>{COPY.endsSoon(name, at(endsAt))}</Told>
          {children}
        </>
      )}
      {waitUntil !== null && (
        <Told>{(slow ? COPY.slow : COPY.wait)(name, at(waitUntil))}</Told>
      )}
      {failed && waitUntil === null && !syncing && !still && (
        <Told alert>
          {(way === 'write' ? COPY.failedWrite : COPY.failed)(name)}
        </Told>
      )}
      {waitUntil === null && !syncing && !still && !sends?.needsFile && (
        <Choice disabled={busy} onPress={() => act({ action: 'sincronizar' })}>
          <Text>{COPY.now[way]}</Text>
        </Choice>
      )}
      {sends && sends.asks.length > 0 && !still && (
        <Asks
          view={view}
          asks={sends.asks}
          busy={busy}
          act={act}
          openUrl={openUrl}
        />
      )}
      {undo && (
        <Undo
          name={name}
          undo={undo}
          waitUntil={waitUntil}
          busy={busy}
          act={act}
        />
      )}
    </>
  )
}

/** The titles that may already be on her list there. One answer does for all;
 * the list, which may be long, is folded with one for each. */
function Asks({
  view: { service },
  asks,
  busy,
  act,
  openUrl,
}: {
  view: AppServiceView
  asks: readonly AskedView[]
  busy: boolean
  act: (step: ServiceAct) => void
  openUrl: Links['openUrl']
}) {
  const [open, setOpen] = useState(false)
  const words = COPY.sends
  const name = SERVICE_NAMES[service]
  // The ones she sees: another may have come since.
  const say = (answer: 'criar' | 'deixar', of: readonly AskedView[]) =>
    act({ action: 'criar', answer, ids: of.map(({ id }) => id) })
  return (
    <View className="gap-3">
      <Text accessibilityRole="header" className="text-title-s">
        {words.title(asks.length)}
      </Text>
      <Text className="text-body-m">{words.lead(name)}</Text>
      <Choice disabled={busy} onPress={() => say('criar', asks)}>
        <Text>{words.createAll(asks.length)}</Text>
      </Choice>
      <Choice disabled={busy} onPress={() => say('deixar', asks)}>
        <Text>{words.leave}</Text>
      </Choice>
      <Text className="text-caption text-fg-2">{words.leftOut}</Text>
      <ListRow
        title={words.list}
        expanded={open}
        onPress={() => setOpen(!open)}
      />
      {open &&
        asks.map((one) => {
          const line = words.line(one)
          return (
            <View key={one.id} className="gap-1 border-t border-line pt-3">
              <Text className="text-title-s">{line}</Text>
              <View className="flex-row flex-wrap gap-2">
                <Choice
                  quiet
                  accessibilityLabel={COPY.waiting.thereLabel(line, name)}
                  onPress={() =>
                    openUrl(`https://myanimelist.net/anime/${one.id}`)
                  }
                >
                  <Text>{COPY.waiting.there(name)}</Text>
                </Choice>
                <Choice
                  quiet
                  disabled={busy}
                  accessibilityLabel={words.label(words.create(name), line)}
                  onPress={() => say('criar', [one])}
                >
                  <Text>{words.create(name)}</Text>
                </Choice>
                <Choice
                  quiet
                  disabled={busy}
                  accessibilityLabel={words.label(words.leave, line)}
                  onPress={() => say('deixar', [one])}
                >
                  <Text>{words.leave}</Text>
                </Choice>
              </View>
            </View>
          )
        })}
    </View>
  )
}

/** The deletion that stopped, with her two answers: the one that keeps goes at
 * once, and the other asks first. */
function Stopped({
  name,
  stopped: { id, titles, of },
  busy,
  act,
}: {
  name: string
  stopped: NonNullable<AppServiceView['stopped']>
  busy: boolean
  act: (step: ServiceAct) => void
}) {
  const { stop } = COPY
  const answer = (said: 'tirar' | 'devolver') =>
    act({ action: 'responder', stop: id, answer: said })
  return (
    <View className="gap-3">
      <View
        accessibilityRole="alert"
        className="gap-1 rounded-md bg-sunken p-3"
      >
        <Text className="text-title-s">{stop.title}</Text>
        <Text className="text-body-m">{stop.text(name, titles, of)}</Text>
      </View>
      <Choice primary disabled={busy} onPress={() => answer('devolver')}>
        <Text>{stop.keep(name)}</Text>
      </Choice>
      <Choice
        disabled={busy}
        onPress={() =>
          ask({
            title: stop.ask.title(titles),
            text: stop.ask.text(name),
            cancel: stop.ask.no,
            answers: [
              {
                text: stop.ask.yes,
                danger: true,
                onPress: () => answer('tirar'),
              },
            ],
          })
        }
      >
        <Text>{stop.confirm}</Text>
      </Choice>
    </View>
  )
}

/** What the Finder sent there, which she may take back for 30 days. */
function Undo({
  name,
  undo: { until, changes, checks, running, stayed },
  waitUntil,
  busy,
  act,
}: {
  name: string
  undo: NonNullable<AppServiceView['undo']>
  waitUntil: number | null
  busy: boolean
  act: (step: ServiceAct) => void
}) {
  const { undo } = COPY
  if (running)
    return (
      <Told>
        {waitUntil === null
          ? undo.running(name)
          : undo.waits(name, at(waitUntil))}
      </Told>
    )
  const left = stayed > 0 && <Told>{undo.stayed(stayed, name)}</Told>
  if (changes === 0) return left || null
  return (
    <View className="gap-2">
      {left}
      <Text accessibilityRole="header" className="text-title-s">
        {undo.title}
      </Text>
      <Text className="text-body-m">{undo.text(changes, name, at(until))}</Text>
      <Choice
        disabled={busy}
        onPress={() =>
          ask({
            title: undo.ask.title(name),
            text: `${undo.ask.text(name)} ${checks ? undo.ask.checked : undo.ask.unchecked(name)}`,
            cancel: undo.ask.no,
            answers: [
              {
                text: undo.ask.yes,
                onPress: () => act({ action: 'desfazer' }),
              },
            ],
          })
        }
      >
        <Text>{undo.button}</Text>
      </Choice>
    </View>
  )
}

/** A button that opens the browser, and says when it could not. */
function OpensSite({
  words,
  primary,
  open,
}: {
  words: string
  primary: boolean
  open: () => Promise<void>
}) {
  const [failed, setFailed] = useState(false)
  const [opening, setOpening] = useState(false)
  async function press() {
    setFailed(false)
    setOpening(true)
    // The device says why in its own log; here only that it did not open.
    await open().catch(() => setFailed(true))
    setOpening(false)
  }
  return (
    <>
      <Choice primary={primary} disabled={opening} onPress={() => void press()}>
        <Text>{words}</Text>
      </Choice>
      {failed && <Told alert>{APP.page.failed}</Told>}
    </>
  )
}

/** What is read, kept and sent, folded, and the way to connect. */
function Connect({
  view: { service, login },
  label,
  busy,
  run,
  front,
  links,
  refused,
  lead = false,
}: {
  view: AppServiceView
  label: string
  /** Closed, it is a button in place of a row (#5146). */
  lead?: boolean
  busy: boolean
  run: Run
  front: boolean
  links: Links
  /** Why the login typed here did not go. */
  refused: AppServiceError | undefined
}) {
  const [open, setOpen] = useState(false)
  const place = useRef<ViewNode>(null)
  useEffect(() => {
    if (lead && open && place.current) landOn(place.current)
  }, [lead, open])
  const name = SERVICE_NAMES[service]
  if (lead && !open)
    return (
      <Choice primary onPress={() => setOpen(true)}>
        <Text>{label}</Text>
      </Choice>
    )
  return (
    <>
      {!lead && (
        <ListRow title={label} expanded={open} onPress={() => setOpen(!open)} />
      )}
      {open && (
        <View className="gap-3">
          <ConsentWords service={service} place={lead ? place : undefined} />
          {login === 'password' ? (
            front && (
              <Password
                service={service}
                label={label}
                busy={busy}
                run={run}
                refused={refused}
              />
            )
          ) : (
            <>
              <OpensSite
                words={label}
                primary={lead}
                open={() => links.openSite(service)}
              />
              <Text className="text-caption text-fg-2">
                {APP.page.after(name)}
              </Text>
            </>
          )}
        </View>
      )}
    </>
  )
}

/** The button she pressed gave its place to what `node` begins (#5146): the
 * keyboard and TalkBack go there, and not to the top of the page. */
function landOn(node: ViewNode) {
  if (Platform.OS === 'web') return node.focus()
  node.requestTVFocus()
  AccessibilityInfo.sendAccessibilityEvent(node, 'focus')
}

export function ConsentWords({
  service,
  place,
}: {
  service: ServiceId
  /** Its first line, which then takes the focus. */
  place?: Ref<ViewNode> | undefined
}) {
  if (!isConnectable(service)) return null
  return CONSENTS[service].does.map(({ title, items }, index) => (
    <View key={title} className="gap-1">
      {place && index === 0 ? (
        <View ref={place} accessible focusable accessibilityRole="header">
          <Text className="text-title-s">{title}</Text>
        </View>
      ) : (
        <Text className="text-title-s">{title}</Text>
      )}
      {items.map((item) => (
        <Text key={item} className="text-body-m">
          {`• ${item}`}
        </Text>
      ))}
    </View>
  ))
}

/** Her name and password at a service with no page to ask her. The fields hold
 * them only until she sends: both are gone before the answer comes. */
function Password({
  service,
  label,
  busy,
  run,
  refused,
}: {
  service: ServiceId
  label: string
  busy: boolean
  run: Run
  refused: AppServiceError | undefined
}) {
  const [username, setUsername] = useState('')
  const [password, setPassword] = useState('')
  const [consent, setConsent] = useState(false)
  const [missing, setMissing] = useState<'dados' | 'consentimento'>()
  const name = SERVICE_NAMES[service]
  const words = COPY.password
  // Android may show the last letter typed: no picture of it anywhere.
  useSecretOnScreen('password')
  function send() {
    if (busy) return
    if (!username.trim() || !password) return setMissing('dados')
    if (!consent) return setMissing('consentimento')
    setMissing(undefined)
    const typed = { username: username.trim(), password }
    setPassword('')
    void run(service, { action: 'entrar', consent: true, ...typed }).then(
      (done) => {
        if (done) setUsername('')
      },
    )
  }
  return (
    <>
      <Told>{words.warning(name)}</Told>
      <Credential
        named
        title={words.username(name)}
        value={username}
        change={setUsername}
        secret={false}
        television={false}
        limit={500}
      />
      <Credential
        named
        title={words.secret(name)}
        value={password}
        change={setPassword}
        secret
        television={false}
        limit={500}
        submit={send}
      />
      <Checkbox checked={consent} onCheckedChange={setConsent}>
        <Text className="flex-1 text-body-m">{COPY.consent}</Text>
      </Checkbox>
      {missing ? (
        <Told alert>{COPY.errors[missing](name)}</Told>
      ) : (
        refused &&
        !busy && <Told alert>{appServiceErrorWords(refused, name)}</Told>
      )}
      <Choice primary disabled={busy} onPress={send}>
        <Text>{label}</Text>
      </Choice>
      <Text className="text-caption text-fg-2">{words.after}</Text>
    </>
  )
}

/** The file of her list there: the only way in from a service the Finder does
 * not read. */
function FileWay({
  view: { service, way, sends },
  open,
}: {
  view: AppServiceView
  open: Links['importList']
}) {
  const name = SERVICE_NAMES[service]
  return (
    <>
      <Text className="text-body-m">
        {way === 'write' ? COPY.oneWay(name) : COPY.file.text(name)}
      </Text>
      <Choice
        primary={sends?.needsFile === true}
        accessibilityLabel={COPY.file.linkLabel(name)}
        onPress={() => open(false)}
      >
        <Text>{COPY.file.link}</Text>
      </Choice>
      <Text className="text-caption text-fg-2">{COPY.file.how(name)}</Text>
      <Choice quiet onPress={() => open(true)}>
        <Text>{COPY.file.have}</Text>
      </Choice>
    </>
  )
}

/** What found no place, folded: a list may be long. */
function Waiting({
  view: { service, way, waiting },
  busy,
  act,
  links,
}: {
  view: AppServiceView
  busy: boolean
  act: (step: ServiceAct) => void
  links: Links
}) {
  const [open, setOpen] = useState(false)
  const words = COPY.waiting
  return (
    <>
      <ListRow
        title={words.title(waiting.length)}
        expanded={open}
        onPress={() => setOpen(!open)}
      />
      {open && (
        <View className="gap-3">
          <Text className={quiet}>
            {way === 'both' ? words.lead : words.leadFile}
          </Text>
          {waiting.map((title) => (
            <WaitingRow
              key={title.key}
              service={service}
              waiting={title}
              busy={busy}
              dismiss={() => act({ action: 'dispensar', key: title.key })}
              links={links}
            />
          ))}
        </View>
      )}
    </>
  )
}

function WaitingRow({
  service,
  waiting,
  busy,
  dismiss,
  links,
}: {
  service: ServiceId
  waiting: WaitingView
  busy: boolean
  dismiss: () => void
  links: Links
}) {
  const words = COPY.waiting
  const { name, line, why } = waitingWords(service, waiting)
  const site = SERVICE_NAMES[service]
  const { title, page, reason, kind, name: known } = waiting
  return (
    <View className="gap-1 border-t border-line pt-3">
      <Text className="text-title-s">{line}</Text>
      <Text className="text-caption text-fg-2">{why}</Text>
      <View className="flex-row flex-wrap gap-2">
        {/* A title the Catálogo lacks has no page here. */}
        {title !== null && reason !== 'not_in_catalog' ? (
          <Choice
            quiet
            accessibilityLabel={words.openLabel(name)}
            onPress={() => links.openTitle(title, kind === 'show')}
          >
            <Text>{words.open}</Text>
          </Choice>
        ) : (
          known !== null && (
            <Choice
              quiet
              accessibilityLabel={words.findLabel(name)}
              onPress={() => links.find(known)}
            >
              <Text>{words.find}</Text>
            </Choice>
          )
        )}
        {page?.startsWith('https://') && (
          <Choice
            quiet
            accessibilityLabel={words.thereLabel(name, site)}
            onPress={() => links.openUrl(page)}
          >
            <Text>{words.there(site)}</Text>
          </Choice>
        )}
        <Choice
          quiet
          disabled={busy}
          accessibilityLabel={words.dismissLabel(name)}
          onPress={dismiss}
        >
          <Text>{words.dismiss}</Text>
        </Choice>
      </View>
    </View>
  )
}

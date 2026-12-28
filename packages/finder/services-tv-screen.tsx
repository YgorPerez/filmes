// Serviços conectados on the TV (#4231). A TV is nobody's (ADR 0021): it leads her to the phone with a QR of the site's page, and
// for a service that gives a code it connects here, once she confirmed on her own Conta that it is her. No password is typed here,
// and what needs one, a sync, an undo or a title is the phone's.
import { SERVICE_NAMES, type ServiceId } from '@filmes/engine/service-ids'
import {
  useEffect,
  useEffectEvent,
  useRef,
  useState,
  type ReactNode,
} from 'react'
import { AppState, View } from 'react-native'
import { Choice, PinPrompt } from './access'
import { ApprovalQr, type Approval } from './approval-qr'
import { shortDateTime } from './dates'
import { Image } from './image'
import { BackLink, PageTitle, ReadingRow, SectionTitle } from './page-parts'
import {
  APP_SERVICES_WORDS as APP,
  CONSENTS,
  followCode,
  isConnectable,
  SERVICES_WORDS as COPY,
  isLocked,
  isRefused,
  shownServices,
  type TvCodeAnswer,
  type TvCodeEnd,
  type TvServiceCode,
  type TvServices,
  type TvServiceView,
} from './service-connections'
import { Text } from './ui/text'
import { usePageBack } from './use-page-back'

const WORDS = APP.tv

/** The code with its QR, which the native side draws; none for an address it
 * does not know. */
type DrawnCode = TvServiceCode & { qr?: string }

/** What the TV asks of the server, all but the first by her approval. */
export type TvSteps = {
  start: () => Promise<{ code: string; approval?: Approval | undefined }>
  services: () => Promise<TvServices>
  code: (service: ServiceId) => Promise<{ code: DrawnCode | null }>
  ask: () => Promise<TvCodeAnswer>
  leave: () => void
}

/** Her PIN on this TV. Você reads the profiles again, which closes the ones
 * that have one, and the site answers only with hers open. */
export type TvPin = {
  name: string
  locked: () => boolean
  unlock: (person: string, pin: string) => Promise<void>
}

type Asked = { code: string; approval?: Approval | undefined }
type Stage =
  | { at: 'phone'; failed?: true }
  /** `next`: where her PIN leads. `begun`: an approval waits behind it. */
  | { at: 'pin'; next: () => Promise<Stage>; begun?: true }
  | { at: 'approve'; asked: Asked; said?: 'refused' | 'offline' | 'ended' }
  | {
      at: 'list'
      page: TvServices
      said?: { service: ServiceId; what: 'connected' | 'noCode' | 'offline' }
    }
  | { at: 'consent' | 'onPhone'; service: ServiceId; page: TvServices }
  | { at: 'code'; service: ServiceId; page: TvServices; code: DrawnCode }
  | { at: 'over' | 'lost'; service: ServiceId; page: TvServices }

type SiteQr = { url: string; qr: string }

export function ServicesTvScreen({
  id,
  person,
  qr,
  steps,
  pin,
  back,
  first = { at: 'phone' },
}: {
  /** This TV in its Casa. */
  id: string | undefined
  person: string
  /** The QR of the site's page. */
  qr: () => Promise<SiteQr>
  /** None on a TV in no Casa. */
  steps: TvSteps | undefined
  pin?: TvPin | undefined
  back: () => void
  /** Where a story opens. */
  first?: Stage
}) {
  const [stage, setStage] = useState<Stage>(first)
  const [busy, setBusy] = useState(false)
  const [site, setSite] = useState<SiteQr | null>(null)
  const here = useRef(true)
  const readQr = useEffectEvent(() =>
    qr().then(
      (drawn) => here.current && setSite(drawn),
      // The address stands in its place: the QR only spares the typing.
      () => undefined,
    ),
  )
  const inside = stage.at !== 'phone'
  const begun = stage.at === 'pin' ? stage.begun : inside
  const leave = useEffectEvent(() => {
    if (begun) steps?.leave()
  })
  useEffect(() => {
    here.current = true
    void readQr()
    return () => {
      here.current = false
      leave()
    }
  }, [])
  /** Raised as she leaves a stage: an answer to it changes nothing. */
  const visit = useRef(0)
  function leaveFor(next: Stage) {
    visit.current++
    setBusy(false)
    setStage(next)
  }
  /** One question at a time. */
  async function step(asks: Promise<Stage>) {
    const asked = visit.current
    setBusy(true)
    const next = await asks
    if (!here.current || visit.current !== asked) return
    setBusy(false)
    setStage(next)
  }
  function up() {
    if ('page' in stage && stage.at !== 'list')
      leaveFor({ at: 'list', page: stage.page })
    else if (stage.at === 'phone') back()
    else {
      if (begun) steps?.leave()
      leaveFor({ at: 'phone' })
    }
  }
  usePageBack(inside, up)
  // Another app over it: whoever takes the remote next is not her.
  const covered = useEffectEvent(() => {
    leave()
    leaveFor({ at: 'phone' })
  })
  useEffect(() => {
    const state = AppState.addEventListener('change', (now) => {
      if (now === 'background') covered()
    })
    return () => state.remove()
  }, [])

  // Without a Casa no stage past the first one opens.
  const ask = steps?.ask
  // The device keeps why each of these failed; the page says what to do.
  const approve = async (said?: 'ended'): Promise<Stage> => {
    if (!steps) return { at: 'phone' }
    return steps.start().then(
      (asked): Stage => ({ at: 'approve', asked, ...(said && { said }) }),
      (): Stage => ({ at: 'phone', failed: true }),
    )
  }
  const confirm = async (said?: 'ended'): Promise<Stage> =>
    pin?.locked() ? { at: 'pin', next: () => approve(said) } : approve(said)
  /** A step of her approval. When her profile closed on the way, her PIN opens
   * it and the same step goes on. */
  const proven = (
    go: () => Promise<Stage>,
    failed: (refused: boolean) => Stage | Promise<Stage>,
  ): Promise<Stage> =>
    go().catch((error: unknown) =>
      pin && isLocked(error)
        ? { at: 'pin', begun: true, next: () => proven(go, failed) }
        : failed(isRefused(error)),
    )
  const showCode = (service: ServiceId, page: TvServices) => {
    if (!steps) return
    const none = (what: 'noCode' | 'offline'): Stage => ({
      at: 'list',
      page,
      said: { service, what },
    })
    void step(
      proven(
        async () => {
          const { code } = await steps.code(service)
          return code ? { at: 'code', service, page, code } : none('noCode')
        },
        (refused) => (refused ? confirm('ended') : none('offline')),
      ),
    )
  }
  const list = (failed: (refused: boolean) => Stage | Promise<Stage>) => {
    if (!steps) return
    void step(
      proven(
        async () => ({ at: 'list', page: await steps.services() }),
        failed,
      ),
    )
  }

  if (stage.at === 'pin' && pin)
    return (
      <PinPrompt
        television
        profile={{ person, name: pin.name }}
        unlock={pin.unlock}
        cancel={up}
        done={() => void step(stage.next())}
      />
    )
  const title = 'service' in stage ? SERVICE_NAMES[stage.service] : COPY.title
  return (
    <>
      <BackLink
        label={
          stage.at === 'phone'
            ? 'Ajustes'
            : 'page' in stage && stage.at !== 'list'
              ? COPY.title
              : 'Voltar'
        }
        preferred={
          stage.at === 'onPhone' ||
          stage.at === 'code' ||
          (stage.at === 'phone' && !steps) ||
          (stage.at === 'list' && !choices(stage.page).length)
        }
        onPress={up}
      />
      <PageTitle>{title}</PageTitle>
      {stage.at === 'phone' && (
        <OnPhone site={site}>
          <Text className="text-body-l text-fg-2">
            {site
              ? WORDS.lead
              : WORDS.leadNoQr('finder.temestudo.cloud/servicos')}
          </Text>
          {steps && (
            <>
              <Choice
                preferred
                disabled={busy}
                onPress={() => void step(confirm())}
              >
                <Text>{WORDS.here}</Text>
              </Choice>
              <Text className="text-body-m text-fg-2">
                {stage.failed ? APP.errors.offline : WORDS.hereLead}
              </Text>
            </>
          )}
        </OnPhone>
      )}
      {stage.at === 'approve' && (
        <>
          <Text
            accessibilityRole={stage.said && 'alert'}
            className="text-body-m text-fg-2"
          >
            {stage.said === 'offline'
              ? APP.errors.offline
              : stage.said
                ? WORDS[stage.said]
                : WORDS.approve(person)}
          </Text>
          <ApprovalQr
            television
            primary
            device={id ?? ''}
            code={stage.asked.code}
            personal={person}
            approval={stage.asked.approval}
            openPage={() => undefined}
            authorized={() => {
              if (!busy)
                list((refused) => ({
                  ...stage,
                  said: refused ? 'refused' : 'offline',
                }))
            }}
          />
        </>
      )}
      {stage.at === 'list' && (
        <List
          stage={stage}
          choose={(service, code) =>
            setStage({
              at: code ? 'consent' : 'onPhone',
              service,
              page: stage.page,
            })
          }
        />
      )}
      {stage.at === 'consent' && isConnectable(stage.service) && (
        <>
          {CONSENTS[stage.service].does.map(({ title, items }) => (
            <ReadingRow key={title} television className="gap-1 px-2 py-1">
              <Text className="text-title-s">{title}</Text>
              {items.map((item) => (
                <Text key={item} className="text-body-m">{`• ${item}`}</Text>
              ))}
            </ReadingRow>
          ))}
          <Choice
            primary
            preferred
            disabled={busy}
            onPress={() => showCode(stage.service, stage.page)}
          >
            <Text>{WORDS.agree}</Text>
          </Choice>
        </>
      )}
      {stage.at === 'onPhone' && (
        <OnPhone site={site}>
          <Text className="text-body-l text-fg-2">
            {(isFile(stage) ? WORDS.onPhoneFile : WORDS.onPhoneLead)(
              SERVICE_NAMES[stage.service],
            )}
          </Text>
          <Text className="text-body-m text-fg-2">
            finder.temestudo.cloud/servicos
          </Text>
        </OnPhone>
      )}
      {stage.at === 'code' && ask && (
        <Code
          key={stage.code.code}
          name={title}
          code={stage.code}
          ask={ask}
          done={(over) => {
            const { service, page } = stage
            if (over.end === 'connected')
              setStage({
                at: 'list',
                page: over.page,
                said: { service, what: 'connected' },
              })
            else if (over.end === 'ended') void step(confirm('ended'))
            else if (over.end === 'locked') {
              const until = Date.now() + over.left
              setStage({
                at: 'pin',
                begun: true,
                // The code waits on for what is left of it by then.
                next: async () => ({
                  ...stage,
                  code: { ...stage.code, left: until - Date.now() },
                }),
              })
            } else setStage({ at: over.end, service, page })
          }}
        />
      )}
      {(stage.at === 'over' || stage.at === 'lost') && (
        <>
          <Text accessibilityRole="alert" className="text-body-l">
            {WORDS[stage.at]}
          </Text>
          <Choice
            preferred
            disabled={busy}
            onPress={() =>
              stage.at === 'over'
                ? showCode(stage.service, stage.page)
                : list((refused) =>
                    refused ? confirm('ended') : { at: 'phone', failed: true },
                  )
            }
          >
            <Text>{stage.at === 'over' ? WORDS.again : COPY.title}</Text>
          </Choice>
        </>
      )}
    </>
  )
}

/** The QR of the site's page, beside what to do with it. */
function OnPhone({
  site,
  children,
}: {
  site: SiteQr | null
  children: ReactNode
}) {
  return (
    <View className="flex-row items-center gap-8">
      {site && (
        <Image
          source={{ uri: site.qr }}
          // The TV's focus has nothing to press on it (#3769).
          accessible={false}
          importantForAccessibility="yes"
          accessibilityLabel={WORDS.qr}
          style={{ width: 240, height: 240 }}
        />
      )}
      <View className="flex-1 gap-4">{children}</View>
    </View>
  )
}

/** The services she may press: not connected or soon to end, and with a way to
 * connect. */
const choices = ({ child, services }: TvServices) =>
  child
    ? []
    : shownServices(services).shown.filter(
        ({ connected, endsAt }) => !connected || endsAt != null,
      )

const isFile = ({ service, page }: { service: ServiceId; page: TvServices }) =>
  page.services.some((view) => view.service === service && view.way === 'file')

const stateOf = ({ connected, syncing, way }: TvServiceView) =>
  connected
    ? syncing
      ? `${COPY.connected} · sincronizando`
      : COPY.connected
    : way === 'file'
      ? COPY.onlyFile
      : undefined

function List({
  stage: { page, said },
  choose,
}: {
  stage: Extract<Stage, { at: 'list' }>
  choose: (service: ServiceId, code: boolean) => void
}) {
  const { shown, newer } = shownServices(page.services)
  const open = choices(page)
  return (
    <>
      {said && (
        <Text
          accessibilityRole={said.what === 'connected' ? undefined : 'alert'}
          accessibilityLiveRegion="polite"
          className="rounded-md bg-sunken p-3 text-body-m"
        >
          {said.what === 'offline'
            ? APP.errors.offline
            : WORDS[said.what](SERVICE_NAMES[said.service])}
        </Text>
      )}
      {page.child && <Text className="text-body-l">{COPY.child}</Text>}
      {shown.map((view) => {
        const name = SERVICE_NAMES[view.service]
        const state = stateOf(view)
        return (
          <View key={view.service} className="flex-row items-center gap-4">
            <View className="flex-1">
              <SectionTitle>{name}</SectionTitle>
              {state && <Text className="text-body-m text-fg-2">{state}</Text>}
              {!page.child && view.endsAt != null && (
                <Text className="text-body-m">
                  {COPY.endsSoon(name, shortDateTime(view.endsAt))}
                </Text>
              )}
            </View>
            {open.includes(view) && (
              <Choice
                preferred={view === open[0]}
                accessibilityLabel={
                  view.code ? WORDS.connect(name) : `${name}, ${WORDS.onPhone}`
                }
                onPress={() => choose(view.service, view.code)}
              >
                <Text>{view.code ? WORDS.connect(name) : WORDS.onPhone}</Text>
              </Choice>
            )}
          </View>
        )
      })}
      {newer && <Text className="text-body-m">{APP.newer}</Text>}
      {!page.child && (
        <Text className="text-body-m text-fg-2">{WORDS.managed}</Text>
      )}
    </>
  )
}

/** The code, the address and the QR of both, until she says yes there. */
function Code({
  name,
  code,
  ask,
  done,
}: {
  name: string
  code: DrawnCode
  ask: TvSteps['ask']
  done: (end: TvCodeEnd) => void
}) {
  const finish = useEffectEvent(done)
  const question = useEffectEvent(ask)
  useEffect(() => {
    let live = true
    let timer: ReturnType<typeof setTimeout> | undefined
    void followCode(() => question(), code, {
      here: () => live,
      wait: (ms) =>
        new Promise((resolve) => {
          timer = setTimeout(resolve, ms)
        }),
    }).then((end) => end && live && finish(end))
    return () => {
      live = false
      clearTimeout(timer)
    }
  }, [code])
  return (
    <View className="flex-row items-center gap-8">
      {code.qr && (
        <Image
          source={{ uri: code.qr }}
          accessible={false}
          importantForAccessibility="yes"
          accessibilityLabel={WORDS.codeQr(name)}
          style={{ width: 240, height: 240 }}
        />
      )}
      <View className="flex-1 gap-4">
        <Text className="text-body-l text-fg-2">
          {WORDS.code(name, code.page.replace('https://', ''))}
        </Text>
        <Text
          accessibilityLabel={code.code.split('').join(' ')}
          className="text-display"
          style={{ letterSpacing: 3 }}
        >
          {code.code}
        </Text>
        <Text accessibilityLiveRegion="polite" className="text-body-m">
          {WORDS.waiting(name)}
        </Text>
      </View>
    </View>
  )
}

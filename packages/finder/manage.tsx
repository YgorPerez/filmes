import type { ThemePreference } from './viewer-theme'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { AppState, BackHandler, Linking, Text, View } from 'react-native'
import {
  type AccountPage,
  MemberList,
  DEEPL_STATUS,
  HOUSEHOLDS,
  type AdminPage,
  OPEN_SUBTITLES,
  providerLines,
  statusLine,
  SERVICE_SITES,
  type PairedDevice,
  type DeviceStatuses,
} from './administration'
import { DebridKeys } from './debrid-keys'
import { HouseholdFilms } from './household-films'
import {
  DEVICE_WORDS,
  ENTER_WORDS,
  HOUSEHOLD_PAGE,
  isDebridTitle,
  lastUse,
  namedDevices,
  SERVICE_WORDS,
  serviceTitle,
} from './household-page'
import type { Search } from './list-editor'
import {
  BackLink,
  ListRow,
  PageTitle,
  RowGroup,
  SectionTitle,
} from './page-parts'
import { administrationExit } from './client'
import { actionFailed } from './app-failure-report'
import { SIGN_IN_WORDS } from './screens'
import { heading, body } from './cinema'
import { ApprovalQr, type Approval } from './approval-qr'
import { HiddenCode } from './qr-first'
import {
  Choice,
  Credential,
  dangerLabel,
  FieldsForm,
  label,
  link,
  primaryLabel,
} from './access'
import { SETTINGS } from './settings'
import type { Menu } from './app-screens'
import { profileReturn, type ProfileVisit } from './tab-pages'
import { ServiceSite } from './service-site'
import {
  PROFILE_TITLES,
  ProfileSections,
  type ProfileSection,
} from './profile-sections'
import { PinSettings } from './settings-screens'

import type { PersonalClient, PersonalPairing } from './personal'
import { ask } from './question'
import { TV_GUIDE } from './tv-guide'
import { useBroughtIn } from './use-landing'
import { toast } from './toast'

type Command = Record<string, unknown>
type Props = {
  onTheme: (person: string, value: ThemePreference) => void
  /** What she changes, for the page she goes back to. */
  visit?: ProfileVisit
  account: PersonalClient
  television: boolean
  id: string
  code: string
  approval?: Approval
  /** Brings it once it is to show, where the page did not wait for it. */
  askApproval?: () => Promise<Approval | undefined>
  path?: string
  /** The part of the Casa she tapped (#2988): it opens after the code. */
  part?: string
  /** Who can give the code: the Casa's Donos. */
  managers?: string
  /** Films for the Coleção and Queremos ver, as her profile searches. */
  search?: Search
  personal?: string
  /** The profile in use, which Ajustes opened this from; none from the picker. */
  inUse?: string
  /** What of her profile the page is about (#2961). */
  section?: ProfileSection
  menu?: Menu
  /** Editar perfil also leads to Reprodução, under the same authorization. */
  both?: boolean
  /** The app's address, where the Avatars are (#1951). */
  origin: string
  send: (
    command: Command,
  ) => Promise<AdminPage | AccountPage | { kind: 'login' }>
  /** Her page without an approval, as the profile the device has open. */
  openedProfile?: (person: string, command: Command) => Promise<AccountPage>
  /** The live status of the Casa's services (#2132). */
  serviceStatus: () => Promise<DeviceStatuses>
  signedOut: (screen: { kind: 'login' }) => void
  /** Opens the guide to put Finder on a TV (#4021); none on a TV. */
  tvGuide?: () => void
  exit: () => void
}

const page = HOUSEHOLDS.page
const HERE = (device: string) => `${device} (este aparelho)`
function button(
  title: string,
  press: () => void,
  preferred = false,
  danger = false,
) {
  return (
    <Choice key={title} onPress={press} preferred={preferred} danger={danger}>
      <Text className={danger ? dangerLabel : label}>{title}</Text>
    </Choice>
  )
}

/** The page after its keys changed places: each still answers as it did, so
 * the words above the remote stay put until the services are asked again. */
const withStatus = (
  next: AdminPage | AccountPage,
  shown: AdminPage | AccountPage | undefined,
) =>
  shown && !('person' in shown) && !('person' in next)
    ? { ...next, status: shown.status }
    : next

// Only the values sent by this change can confirm it. The reread may also
// include an earlier queued save, old playback fields or a different approval.
function confirms(page: AccountPage, command: Command) {
  if (!('playback' in page) || page.person !== command.person) return false
  switch (command.action) {
    case 'playback':
      return matchesFields(page.playback, command.profile)
    case 'titleNames':
      return (
        !!page.titleNames && matchesFields(page.titleNames, command.titleNames)
      )
    case 'avatar':
      return (page.avatar ?? null) === command.avatar
    case 'public':
      return page.public === command.value
    case 'history':
      return page.showHistory === command.value
    default:
      return false
  }
}

/** Compare fields by name, preserving language order and ignoring legacy fields. */
function matchesFields(saved: Record<string, unknown>, requested: unknown) {
  return (
    requested instanceof Object &&
    Object.entries(requested).every(
      ([field, value]) =>
        JSON.stringify(saved[field]) === JSON.stringify(value),
    )
  )
}

export function Manage({
  onTheme,
  visit,
  account,
  id,
  code,
  approval,
  askApproval,
  path,
  part,
  managers,
  search,
  personal,
  inUse,
  menu,
  section = 'profile',
  both = false,
  origin,
  send,
  openedProfile,
  serviceStatus,
  exit,
  signedOut,
  television,
  tvGuide,
}: Props) {
  const [checkingSession, setCheckingSession] = useState(
    Boolean(personal && (!television || openedProfile)),
  )
  /** Her page is open and nobody authorized it: what takes her Conta waits,
   * and the rest is saved as the profile the device has open. */
  const [opened, setOpened] = useState(false)
  /** As `opened`, for a choice that goes right after an answer. */
  const asOpened = useRef(false)
  const openAs = (hers: boolean) => {
    asOpened.current = hers
    setOpened(hers)
  }
  const [manual, setManual] = useState(false)
  const [pairing, setPairing] = useState<PersonalPairing>()
  const checking = useRef(false)
  /** Her last choice of Reprodução while another is on its way (#3369): it
   * carries the ones before it, and goes next. */
  const waiting = useRef<Command>(undefined)
  const [data, setData] = useState<AdminPage | AccountPage>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [deadline, setDeadline] = useState(() => Date.now() + 300_000)
  const [hooks] = useState(() => administrationExit(exit, !television))
  const web = path && origin + path
  const [shown, setShown] = useState(section)
  const back = () => {
    if (shown === section) return hooks.back()
    setShown(section)
    return true
  }
  // The page each status answer belongs to: an older one is dropped.
  const pages = useRef(0)
  /** The Casa page opens without the live status of its services, and it
   * fills in after (#2132): a slow service never holds up the page. */
  async function showStatus(page: number) {
    const status = await serviceStatus().catch(() => undefined)
    if (!status || page !== pages.current || !hooks.active()) return
    setData((shown) =>
      shown && !('person' in shown) ? { ...shown, status } : shown,
    )
  }
  useEffect(() => {
    if (AppState.currentState) hooks.state(AppState.currentState)
    // Without an approval there is none to end.
    const timer = opened
      ? undefined
      : setTimeout(hooks.timeout, Math.max(0, deadline - Date.now()))
    const listener = AppState.addEventListener('change', hooks.state)
    return () => {
      clearTimeout(timer)
      listener.remove()
    }
  }, [hooks, deadline, opened])
  useEffect(() => {
    const listener = BackHandler.addEventListener('hardwareBackPress', back)
    return () => listener.remove()
  })
  async function change(command: Command, verified = false) {
    if (!hooks.active()) return
    if (!verified && busy) {
      if (command.action === 'playback') waiting.current = command
      return
    }
    setBusy(true)
    let next: Command | undefined = command
    while (next) {
      await deliver(next)
      if (!hooks.active()) return
      next = waiting.current
      waiting.current = undefined
    }
    setBusy(false)
  }
  async function deliver(command: Command) {
    const hers = asOpened.current && command.action !== 'open'
    visit?.sent(command)
    if (!hers) hooks.opening()
    await (hers ? openedProfile!(personal!, command) : send(command))
      .then((next) => {
        if (!hers) openAs(false)
        answered(command, next)
      })
      .catch((error: unknown) => unanswered(command, error))
  }
  /** Her page as this device has it open; the approval's own when it has
   * not, as with a PIN nobody typed. */
  async function openHers() {
    if (!personal || !openedProfile) return
    const next = await openedProfile(personal, { action: 'open' }).catch(
      // Without it she authorizes the page, or keeps the one she sees.
      () => null,
    )
    if (!next || !hooks.active()) return
    openAs(true)
    visit?.answered(next)
    // The page keeps the choice that waits, which this answer has not.
    if (!waiting.current) setData(next)
    return next
  }
  function answered(
    command: Command,
    next: Awaited<ReturnType<Props['send']>>,
  ) {
    if (!hooks.active()) return
    if ('kind' in next) return signedOut(next)
    if ('person' in next) visit?.answered(next)
    if (!next.saved && command.action !== 'open')
      toast('Não foi possível salvar. Confira os dados e tente novamente.')
    setMessage(
      personal && command.action !== 'open'
        ? ''
        : !next.saved
          ? 'Não foi possível salvar. Confira os dados.'
          : command.action === 'open'
            ? ''
            : 'Alteração salva.',
    )
    setDeadline(() => Date.now() + 300_000)
    if ('playback' in next && next.saved && command.action === 'playback')
      onTheme(next.person, next.playback.theme ?? 'system')
    // The page keeps the choice that waits, which this answer has not.
    if (!waiting.current)
      setData((shown) =>
        command.action === 'debrid-ordem' ? withStatus(next, shown) : next,
      )
    const page = ++pages.current
    if (!('person' in next)) void showStatus(page)
  }
  /** A change with no answer (#5057), whatever the reason: the approval may be
   * over, or the change saved and only its answer lost. Her page stays, at
   * what the profile this device has open says is saved, and her next change
   * goes by it. The Casa's opens only with another approval. */
  async function unanswered(command: Command, error: unknown) {
    if (!hooks.active()) return
    if (!data || (asOpened.current && command.action === 'open'))
      return setMessage(
        'Confira a autorização. Se o código expirou, saia e peça outro.',
      )
    actionFailed('save_settings', error, personal ? [personal] : [])
    if (!personal) {
      toast('Alteração não confirmada. Autorize a Casa de novo para conferir.')
      return hooks.exit()
    }
    const next = await openHers()
    // The choice that waits carries this one, and says how it went.
    if (!hooks.active() || waiting.current) return
    // What she chose shows until an answer comes, and none may have.
    if (!next)
      setData((shown) =>
        shown && 'playback' in shown
          ? { ...shown, playback: { ...shown.playback } }
          : shown,
      )
    const words = !next
      ? 'Alteração não confirmada. Confira a conexão e tente de novo.'
      : command.action === 'pin'
        ? 'Alteração do PIN não confirmada. Autorize de novo.'
        : !confirms(next, command)
          ? 'Não foi possível salvar. Tente de novo.'
          : ''
    setMessage(words)
    if (words) toast(words)
    else if (command.action === 'playback' && 'playback' in next!)
      onTheme(next.person, next.playback.theme ?? 'system')
  }
  async function handleApproval(
    result: Awaited<ReturnType<PersonalClient['authorizeProfile']>>,
    automatic: boolean,
  ) {
    if (!hooks.active()) return
    if (automatic && result !== 'approved' && openedProfile) return openHers()
    if (result === 'absent') {
      if (automatic) return
      const next = await account.start()
      if (!hooks.active()) return
      setPairing(next)
      await Linking.openURL(next.url)
      return
    }
    if (result === 'denied') {
      setMessage(
        'Não foi possível confirmar este perfil. Confira a Conta ou autorize em outro celular.',
      )
      return
    }
    if (hooks.active()) await change({ action: 'open' }, true)
  }
  async function confirmSelf() {
    if (pairing) {
      const status = await account.poll()
      if (!hooks.active()) return
      if (status !== 'pending') setPairing(undefined)
      if (status !== 'done') {
        setMessage(
          status === 'pending'
            ? 'Confirme a entrada no navegador.'
            : 'Entrada cancelada ou expirada. Tente novamente.',
        )
        return
      }
    }
    await handleApproval(await account.authorizeProfile(id, inUse), false)
  }
  async function verifySelf() {
    if (checking.current || !hooks.active()) return
    checking.current = true
    try {
      await confirmSelf()
    } catch {
      setMessage('Não foi possível verificar a Conta. Tente de novo.')
    }
    checking.current = false
    setBusy(false)
  }
  function retryVerification() {
    if (busy) return
    setMessage('')
    setBusy(true)
    void verifySelf()
  }
  // Replaying an effect must not consume the single-use device proof twice.
  const mounted = useRef(false)
  useEffect(() => {
    mounted.current = true
    return () => {
      mounted.current = false
    }
  }, [])
  useEffect(() => {
    if (!checkingSession || checking.current) return
    checking.current = true
    const asked = television
      ? Promise.resolve(null)
      : account.authorizeProfile(id, inUse)
    void asked
      .then((result) => {
        if (!mounted.current) return
        return result ? handleApproval(result, true) : openHers()
      })
      .catch(() => {
        if (mounted.current)
          setMessage('Não foi possível verificar a Conta. Tente de novo.')
      })
      .finally(() => {
        checking.current = false
        if (mounted.current) setCheckingSession(false)
      })
  })
  useEffect(() => {
    if (!pairing) return
    const listener = AppState.addEventListener('change', (state) => {
      if (state === 'active') retryVerification()
    })
    return () => listener.remove()
  })
  function openPage(url: string) {
    // The browser is part of the approval: these settings wait for it.
    hooks.picker(true)
    Linking.openURL(url).catch(() => {
      hooks.picker(false)
      setMessage('Não foi possível abrir o navegador.')
    })
  }
  const approvalProps = {
    television,
    device: id,
    code,
    personal,
    approval,
    ask: askApproval,
    openPage,
    authorized: () => void change({ action: 'open' }),
  }
  const signIn = (
    <>
      {pairing && (
        <>
          <Choice onPress={() => openPage(pairing.url)}>
            <Text className={label}>Abrir o navegador</Text>
          </Choice>
          <HiddenCode
            television={false}
            link="Mostrar o código"
            code={pairing.code}
            help="Confira se o navegador mostra este mesmo código:"
          />
        </>
      )}
      <Choice primary preferred onPress={retryVerification}>
        <Text className={primaryLabel}>
          {busy ? 'Verificando…' : pairing ? 'Já entrei' : 'Entrar na Conta'}
        </Text>
      </Choice>
      <Choice quiet onPress={() => setManual(!manual)}>
        <Text className={link}>
          {manual ? 'Ocultar o QR' : 'Autorizar em outro celular'}
        </Text>
      </Choice>
    </>
  )
  return (
    <>
      {personal && (
        <View
          style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
          }}
        >
          <BackLink
            label={
              shown !== section
                ? PROFILE_TITLES[section]
                : profileReturn(menu, section).label
            }
            preferred={checkingSession || Boolean(data)}
            onPress={back}
          />
          {data && busy && (
            <Text accessibilityRole="progressbar" className={body}>
              Salvando…
            </Text>
          )}
        </View>
      )}
      <PageTitle>
        {personal
          ? PROFILE_TITLES[shown] +
            // On the phone the words under it name her.
            (data || !television ? '' : ' · @' + personal)
          : (data?.name ?? part ?? SETTINGS.household.title)}
      </PageTitle>
      {message !== '' && (
        <Text accessibilityRole="alert" className={label}>
          {message}
        </Text>
      )}
      {checkingSession ? (
        <Text accessibilityRole="progressbar" className={body}>
          Abrindo perfil…
        </Text>
      ) : !data ? (
        <>
          {personal && !television && (
            <>
              <Text className={body}>
                Entre na Conta de @{personal} para editar este perfil ou
                autorize em outro celular.
              </Text>
              {signIn}
            </>
          )}
          {(!personal || television || manual) && (
            <>
              {managers && <Text className={body}>{managers}</Text>}
              <ApprovalQr
                key={code}
                {...approvalProps}
                primary={!personal || television}
              />
              {web && !personal && (
                <>
                  <Text className={body}>
                    Você também pode administrar esta Casa pelo site. Use a
                    Conta de um Dono da Casa e volte ao Finder quando terminar.
                  </Text>
                  <Text selectable className={body}>
                    {web}
                  </Text>
                  {!television &&
                    button('Abrir esta Casa no navegador', () => {
                      Linking.openURL(web).catch(() =>
                        setMessage(
                          'Não foi possível abrir o navegador. Use o endereço acima em outro aparelho.',
                        ),
                      )
                    })}
                </>
              )}
            </>
          )}
        </>
      ) : personal ? null : (
        <Text className={body}>
          Acesso temporário de até 5 minutos sem salvar.
        </Text>
      )}
      {!personal && (
        <Choice quiet onPress={hooks.exit}>
          <Text className={link}>Sair da administração</Text>
        </Choice>
      )}
      {data &&
        ('person' in data ? (
          'keeper' in data ? (
            <View pointerEvents={busy ? 'none' : 'auto'} className="gap-4">
              <Text className={heading}>PIN de {data.name}</Text>
              <Text className={body}>
                Conta confirmada por @{data.keeper}. Você pode alterar apenas o
                PIN de @{data.person}.
              </Text>
              <PinSettings
                person={data.person}
                pin={data.pin}
                television={television}
                save={(command) => void change(command)}
              />
            </View>
          ) : (
            <ProfileSections
              data={data}
              section={shown}
              openPlayback={both ? () => setShown('playback') : undefined}
              confirm={
                opened && !television ? (
                  <>
                    {signIn}
                    {manual && <ApprovalQr key={code} {...approvalProps} />}
                  </>
                ) : (
                  <ApprovalQr key={code} {...approvalProps} />
                )
              }
              origin={origin}
              television={television}
              busy={busy}
              picker={hooks.picker}
              change={(command) => void change(command)}
            />
          )
        ) : (
          <Settings
            data={data}
            id={id}
            asked={part}
            search={search}
            television={television}
            save={(cmd) => void change(cmd)}
            tvGuide={tvGuide}
          />
        ))}
    </>
  )
}

/** A part of the Casa under its row. The one open before it folds, which can
 * take the row she pressed off the page: it comes back into view (#3202). */
function Fold({
  title,
  preferred,
  open,
  onPress,
  children,
}: {
  title: string
  preferred: boolean
  open: boolean
  onPress: () => void
  children: ReactNode
}) {
  const { ref, onLayout } = useBroughtIn()
  return (
    <View className="gap-2.5" onLayout={open ? onLayout : undefined}>
      <View ref={ref} collapsable={false}>
        <ListRow
          title={title}
          preferred={preferred}
          expanded={open}
          onPress={onPress}
        />
      </View>
      {open && children}
    </View>
  )
}

function Settings({
  data,
  id,
  asked = '',
  search,
  television,
  save,
  tvGuide,
}: {
  data: AdminPage
  id: string
  /** The part she came to change: alone, until she asks for the rest. */
  asked?: string
  search?: Search
  television: boolean
  save: (cmd: Command) => void
  tvGuide?: () => void
}) {
  const opens = isDebridTitle(asked) ? 'debrid' : asked
  const [section, setSection] = useState(opens)
  const [every, setEvery] = useState(!asked)
  const [name, setName] = useState(data.name)
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [deeplKey, setDeeplKey] = useState('')
  const [subtitleUser, setSubtitleUser] = useState('')
  const [subtitlePassword, setSubtitlePassword] = useState('')
  const [chosen, setChosen] = useState(data.chosen)
  const keys = data.debridKeys ?? []
  function fold(title: string, children: ReactNode, part = title) {
    return (
      <Fold
        key={part}
        title={title}
        preferred={opens === part}
        open={section === part}
        onPress={() => setSection(section === part ? '' : part)}
      >
        {children}
      </Fold>
    )
  }
  /** A change for the whole Casa, after a question; `danger` takes something
   * away (a member, a device, a key). */
  function confirmed(
    title: string,
    command: Command,
    clear?: () => void,
    danger = false,
    more?: string,
  ) {
    ask({
      title: title + '?',
      text: ['A mudança vale para toda a Casa · ' + data.name, more]
        .filter(Boolean)
        .join('\n\n'),
      answers: [
        {
          text: 'Confirmar',
          danger,
          onPress: () => {
            clear?.()
            save(command)
          },
        },
      ],
    })
  }
  function confirm(...change: Parameters<typeof confirmed>) {
    const [title, , , danger] = change
    return button(title, () => confirmed(...change), false, danger)
  }
  function field(
    title: string,
    value: string,
    change: (value: string) => void,
    secret = false,
    limit?: number,
  ) {
    return (
      <Credential
        key={title}
        limit={limit ?? (title === page.renameField ? 60 : undefined)}
        title={title}
        value={value}
        change={change}
        secret={secret}
        named
        television={television}
      />
    )
  }
  const household = [
    fold(
      page.rename,
      <FieldsForm
        submit={confirm(page.renameSubmit, { action: 'renomear', name })}
      >
        {field(page.renameField, name, setName)}
      </FieldsForm>,
    ),
    fold(
      page.members,
      <>
        <Text className={label}>
          Tirar alguém mantém o perfil e o histórico.
        </Text>
        <MemberList
          members={data.members}
          row={(member, last) =>
            last ? (
              <Text className={label} key={member.person}>
                {member.name} · {page.lastOwner}
              </Text>
            ) : (
              <ListRow
                key={member.person}
                title={member.name}
                mark="×"
                accessibilityLabel={page.removeLabel(member.name)}
                onPress={() =>
                  confirmed(
                    page.removeLabel(member.name),
                    { action: 'tirar', person: member.person },
                    undefined,
                    true,
                    // She may know the password and have the link (#3205).
                    member.owner && data.access ? ENTER_WORDS.goOn : undefined,
                  )
                }
              />
            )
          }
        />
        {data.others.map((member) => (
          <ListRow
            key={member.person}
            title={member.name}
            mark="+"
            accessibilityLabel={page.add + ' · ' + member.name}
            onPress={() =>
              confirmed(page.add + ' · ' + member.name, {
                action: 'por',
                person: member.person,
              })
            }
          />
        ))}
      </>,
    ),
    fold(
      HOUSEHOLD_PAGE.services,
      <>
        {confirm('Salvar serviços', {
          action: 'servicos',
          services: chosen.map(String),
        })}
        {data.offered.map(({ id, name }) => {
          const selected = chosen.includes(id)
          return button((selected ? '✓ ' : '') + name, () =>
            setChosen(
              selected ? chosen.filter((v) => v !== id) : [...chosen, id],
            ),
          )
        })}
      </>,
    ),
    fold(
      HOUSEHOLD_PAGE.collection,
      <HouseholdFilms
        part="colecao"
        films={data.collection}
        search={search}
        save={save}
      />,
    ),
    fold(
      HOUSEHOLD_PAGE.wanted,
      <HouseholdFilms
        part="lista"
        films={data.wanted}
        search={search}
        save={save}
      />,
    ),
  ]
  const technical = [
    fold(
      HOUSEHOLD_PAGE.access,
      <>
        {data.access === null && (
          <Text className={body}>{ENTER_WORDS.none}</Text>
        )}
        {data.access?.identifier && (
          <Text className={body}>
            {ENTER_WORDS.identifier}: {data.access.identifier}
          </Text>
        )}
        <Text className={body}>
          {ENTER_WORDS.rules} {data.access && ENTER_WORDS.ends}
        </Text>
        <FieldsForm
          submit={confirm(
            SIGN_IN_WORDS.save,
            { action: 'login', identifier, password },
            () => {
              setPassword('')
              setIdentifier('')
            },
          )}
        >
          {field(SIGN_IN_WORDS.identifier, identifier, setIdentifier)}
          {field(SIGN_IN_WORDS.newPassword, password, setPassword, true)}
        </FieldsForm>
      </>,
    ),
    fold(
      serviceTitle(
        'debrid',
        keys.map(({ service }) => service),
      ),
      <DebridKeys
        keys={keys}
        statuses={data.status?.debridKeys ?? []}
        platformKey={data.platformKey}
        keyRequest={data.keyRequest}
        save={save}
        confirmed={confirmed}
        field={field}
      />,
      'debrid',
    ),
    fold(
      serviceTitle('deepl'),
      <>
        <Text className={body}>{SERVICE_WORDS.deepl.lead}</Text>
        <ServiceSite site={SERVICE_SITES.deepl.signUp} />
        <ServiceSite site={SERVICE_SITES.deepl.key} />
        {data.status?.deepl && (
          <Text className={body}>
            {statusLine(data.status.deepl, DEEPL_STATUS)}
          </Text>
        )}
        <FieldsForm
          submit={confirm(
            page.deeplSave,
            { action: 'deepl', key: deeplKey },
            () => {
              setDeeplKey('')
            },
          )}
        >
          {field(page.deeplKey, deeplKey, setDeeplKey, true, 200)}
        </FieldsForm>
        {data.deepl &&
          confirm(
            page.deeplRemove,
            { action: 'deepl-remover' },
            undefined,
            true,
          )}
      </>,
    ),
    fold(
      serviceTitle('opensubtitles'),
      <>
        <Text className={body}>{SERVICE_WORDS.opensubtitles.lead}</Text>
        <View>
          {providerLines(data.status?.subtitleProviders).map((line) => (
            <Text key={line} className={body}>
              {line}
            </Text>
          ))}
        </View>
        <ServiceSite site={SERVICE_SITES.openSubtitles} />
        {data.openSubtitles && (
          <Text className={body}>Conta do OpenSubtitles ligada.</Text>
        )}
        {data.status?.opensubtitles && (
          <Text className={body}>
            {statusLine(data.status.opensubtitles, {
              refused: OPEN_SUBTITLES.refused,
              active: (detail) =>
                OPEN_SUBTITLES.active({ ...detail, username: 'da Casa' }),
            })}
          </Text>
        )}
        <FieldsForm
          submit={confirm(
            OPEN_SUBTITLES.link,
            {
              action: 'opensubtitles',
              username: subtitleUser,
              password: subtitlePassword,
            },
            () => {
              setSubtitleUser('')
              setSubtitlePassword('')
            },
          )}
        >
          {field(
            OPEN_SUBTITLES.username,
            subtitleUser,
            setSubtitleUser,
            false,
            256,
          )}
          {field(
            OPEN_SUBTITLES.password,
            subtitlePassword,
            setSubtitlePassword,
            true,
            256,
          )}
        </FieldsForm>
        {data.openSubtitles &&
          confirm(
            OPEN_SUBTITLES.unlink,
            { action: 'opensubtitles-remover' },
            undefined,
            true,
          )}
      </>,
    ),
    fold(
      HOUSEHOLD_PAGE.devices,
      <RowGroup>
        {namedDevices(data.tvs ?? data.devices.map((id) => ({ id }))).map(
          (device: PairedDevice & { label: string }) => {
            const title = device.id === id ? HERE(device.label) : device.label
            const leave = `${DEVICE_WORDS.disconnect} ${title}`
            return (
              <ListRow
                key={device.id}
                title={title}
                detail={data.tvs && lastUse(device)}
                mark="×"
                accessibilityLabel={leave}
                onPress={() =>
                  confirmed(
                    leave,
                    { action: 'disconnect', device: device.id },
                    undefined,
                    true,
                  )
                }
              />
            )
          },
        )}
        {tvGuide && !data.devices.length && (
          <ListRow title={TV_GUIDE.open} onPress={tvGuide} />
        )}
      </RowGroup>,
    ),
  ]
  if (!every)
    return (
      <>
        {[...household, ...technical].find(({ key }) => key === opens)}
        <ListRow
          title="Outros ajustes da Casa"
          expanded={false}
          onPress={() => setEvery(true)}
        />
      </>
    )
  return (
    <>
      {household}
      <SectionTitle>{HOUSEHOLD_PAGE.technical}</SectionTitle>
      {technical}
    </>
  )
}

import { FileTransfer } from './file-transfer'
import { AccountZip } from './account-zip'
import type { ThemePreference } from './viewer-theme'
import { useEffect, useRef, useState, type ReactNode } from 'react'
import { Alert, AppState, BackHandler, Linking, Text, View } from 'react-native'
import {
  DebridFields,
  DeviceList,
  AccountAdministration,
  type AccountPage,
  MemberList,
  DEEPL_STATUS,
  HOUSEHOLDS,
  type AdminPage,
  DEBRID_STATUS,
  OPEN_SUBTITLES,
  statusLine,
  SERVICE_SITES,
  type DebridService,
  type DeviceStatuses,
} from './administration'
import { PersonCsv } from './person-csv'
import { administrationExit } from './client'
import { HouseholdSignIn } from './screens'
import { heading, codeStyle, body, alert } from './cinema'
import {
  Choice,
  Credential,
  dangerLabel,
  label,
  link,
  primaryLabel,
} from './access'
import { SETTINGS } from './settings'
import {
  AvatarSettings,
  PinSettings,
  PlaybackSettings,
} from './settings-screens'

import type { PersonalClient, PersonalPairing } from './personal'

type Command = Record<string, unknown>
type Props = {
  onTheme: (person: string, value: ThemePreference) => void
  account: PersonalClient
  television: boolean
  id: string
  code: string
  path?: string
  personal?: string
  /** The app's address, where the Avatars are (#1951). */
  origin: string
  send: (
    command: Command,
  ) => Promise<AdminPage | AccountPage | { kind: 'login' }>
  /** The live status of the Casa's services (#2132). */
  serviceStatus: () => Promise<DeviceStatuses>
  signedOut: (screen: { kind: 'login' }) => void
  exit: () => void
}

const page = HOUSEHOLDS.page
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

/** A service's own site (#2131): it opens in the device's browser, and the
 * address stays on screen for a TV without one. */
function site({ label: title, url }: { label: string; url: string }) {
  return (
    <View key={url} className="gap-1">
      {button(title, () => {
        Linking.openURL(url).catch(() => undefined)
      })}
      <Text className={body}>{url}</Text>
    </View>
  )
}

export function Manage({
  onTheme,
  account,
  id,
  code,
  path,
  personal,
  origin,
  send,
  serviceStatus,
  exit,
  signedOut,
  television,
}: Props) {
  const [checkingSession, setCheckingSession] = useState(
    Boolean(personal && !television),
  )
  const [manual, setManual] = useState(false)
  const [pairing, setPairing] = useState<PersonalPairing>()
  const checking = useRef(false)
  const [data, setData] = useState<AdminPage | AccountPage>()
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  const [deadline, setDeadline] = useState(() => Date.now() + 300_000)
  const [hooks] = useState(() => administrationExit(exit, !television))
  const web = path && origin + path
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
    const timer = setTimeout(hooks.timeout, Math.max(0, deadline - Date.now()))
    const listener = AppState.addEventListener('change', hooks.state)
    const back = BackHandler.addEventListener('hardwareBackPress', hooks.back)
    return () => {
      clearTimeout(timer)
      back.remove()
      listener.remove()
    }
  }, [hooks, deadline])
  async function change(command: Command, verified = false) {
    if ((!verified && busy) || !hooks.active()) return
    hooks.opening()
    setBusy(true)
    try {
      const next = await send(command)
      if (!hooks.active()) return
      if ('kind' in next) return signedOut(next)
      if (!next.saved && command.action !== 'open')
        Alert.alert(
          'Não foi possível salvar',
          'Confira os dados e tente novamente.',
        )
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
      setData(next)
      const page = ++pages.current
      if (!('person' in next)) void showStatus(page)
    } catch {
      if (!hooks.active()) return
      if (data) {
        Alert.alert(
          'Alteração não confirmada',
          personal
            ? 'Abra o perfil novamente para conferir se a alteração foi salva.'
            : 'Confira a conexão e autorize a Casa novamente para verificar se a alteração foi salva.',
        )
        hooks.exit()
      } else
        setMessage(
          'Confira a autorização. Se o código expirou, saia e peça outro.',
        )
    }
    if (hooks.active()) setBusy(false)
  }
  async function handleApproval(
    result: Awaited<ReturnType<PersonalClient['authorizeProfile']>>,
    automatic: boolean,
  ) {
    if (!hooks.active()) return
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
        'Não foi possível confirmar este perfil. Confira a Conta ou use o código.',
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
    await handleApproval(await account.authorizeProfile(id), false)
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
    void account
      .authorizeProfile(id)
      .then((result) => {
        if (mounted.current) return handleApproval(result, true)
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
          <Choice quiet onPress={hooks.exit}>
            <Text className={link}>‹ Voltar</Text>
          </Choice>
          {data && busy && (
            <Text accessibilityRole="progressbar" className={body}>
              Salvando…
            </Text>
          )}
        </View>
      )}
      {!personal || !data ? (
        <Text accessibilityRole="header" className={heading}>
          {personal
            ? SETTINGS.profile.title + ' · @' + personal
            : (data?.name ?? SETTINGS.household.title)}
        </Text>
      ) : null}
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
                Entre na conta de @{personal} para editar este perfil ou
                autorize com um código.
              </Text>
              {pairing && (
                <Text selectable className={codeStyle}>
                  {pairing.code}
                </Text>
              )}
              <Choice primary preferred onPress={retryVerification}>
                <Text className={primaryLabel}>
                  {busy
                    ? 'Verificando…'
                    : pairing
                      ? 'Já entrei'
                      : 'Entrar na conta'}
                </Text>
              </Choice>
              <Choice quiet onPress={() => setManual(!manual)}>
                <Text className={link}>
                  {manual ? 'Ocultar código' : 'Autorizar com código'}
                </Text>
              </Choice>
            </>
          )}
          {(!personal || television || manual) && (
            <>
              <Text className={body}>
                Na sua Conta pessoal, abra Casas e escolha esta Casa. Em Finder
                TV, procure o aparelho {id.slice(-4).toUpperCase()}.
              </Text>
              <Text className={body}>
                Em “
                {personal
                  ? 'Autorizar minha Conta no aparelho'
                  : 'Administrar no aparelho'}
                ”, digite o código em até 5 minutos.
              </Text>
              {personal && (
                <Text className={body}>
                  Para um perfil sem Conta, o responsável confirma a própria
                  Conta em “Autorizar só o PIN de @{personal}”.
                </Text>
              )}
              <Text
                selectable
                className={codeStyle}
                style={{ letterSpacing: 3 }}
              >
                {code}
              </Text>
              <Choice
                preferred={!personal || television}
                primary={!personal || television}
                onPress={() => void change({ action: 'open' })}
              >
                <Text
                  className={!personal || television ? primaryLabel : label}
                >
                  Já autorizei
                </Text>
              </Choice>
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
          {SETTINGS.household.lead} Acesso temporário de até 5 minutos sem
          salvar.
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
            <View
              className="gap-6"
              pointerEvents={busy ? 'none' : 'auto'}
              accessibilityState={{ busy }}
            >
              <Text className={body}>{SETTINGS.profile.lead}</Text>
              <AvatarSettings
                person={data.person}
                name={data.name}
                {...(data.avatar && { avatar: data.avatar })}
                origin={origin}
                save={(command) => void change(command)}
              />
              <PlaybackSettings
                person={data.person}
                playback={data.playback}
                save={(command) => void change(command)}
              />
              {!data.confirmPin && (
                <>
                  <FileTransfer
                    key={'files-' + data.person}
                    person={data.person}
                    television={television}
                    picker={hooks.picker}
                  />
                  {!television && (
                    <>
                      <AccountZip
                        key={`zip-${data.person}`}
                        person={data.person}
                        picker={hooks.picker}
                      />
                      <PersonCsv
                        key={data.person}
                        name={data.name}
                        person={data.person}
                        picker={hooks.picker}
                      />
                    </>
                  )}
                </>
              )}
              {data.confirmPin ? (
                <>
                  <Text className={label}>
                    Confirmar Conta para importar, exportar CSV, usar o ZIP ou
                    alterar o PIN de @{data.person}
                  </Text>
                  <Text className={body}>
                    Na página da Casa, em Finder TV, escolha Autorizar minha
                    Conta no aparelho {id.slice(-4).toUpperCase()} e digite o
                    código.
                  </Text>
                  <Text selectable className={codeStyle}>
                    {code}
                  </Text>
                  <Choice onPress={() => void change({ action: 'open' })}>
                    <Text className={label}>Já autorizei</Text>
                  </Choice>
                </>
              ) : (
                <PinSettings
                  person={data.person}
                  pin={data.pin}
                  television={television}
                  save={(command) => void change(command)}
                />
              )}
              <Text accessibilityRole="header" className={label}>
                Privacidade
              </Text>
              <AccountAdministration
                person={data.person}
                open={data.public}
                showHistory={data.showHistory}
                save={(command) => void change(command)}
              />
            </View>
          )
        ) : (
          <Settings
            data={data}
            id={id}
            television={television}
            save={(cmd) => void change(cmd)}
          />
        ))}
    </>
  )
}

function Settings({
  data,
  id,
  television,
  save,
}: {
  data: AdminPage
  id: string
  television: boolean
  save: (cmd: Command) => void
}) {
  const [section, setSection] = useState('')
  const [name, setName] = useState(data.name)
  const [identifier, setIdentifier] = useState('')
  const [password, setPassword] = useState('')
  const [key, setKey] = useState('')
  const [deeplKey, setDeeplKey] = useState('')
  const [subtitleUser, setSubtitleUser] = useState('')
  const [subtitlePassword, setSubtitlePassword] = useState('')
  const [service, setService] = useState(data.service ?? 'premiumize')
  const [chosen, setChosen] = useState(data.chosen)
  function fold(title: string, children: ReactNode) {
    return (
      <View className="gap-2.5">
        <Choice
          selected={section === title}
          onPress={() => setSection(section === title ? '' : title)}
        >
          <View
            style={{
              alignSelf: 'stretch',
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              gap: 12,
            }}
          >
            <Text className={label} style={{ flexShrink: 1 }}>
              {title}
            </Text>
            <Text className={alert}>
              {section === title ? 'Fechar' : 'Abrir'}
            </Text>
          </View>
        </Choice>
        {section === title && children}
      </View>
    )
  }
  /** A change for the whole Casa, after a question; `danger` takes something
   * away (a member, a device, a key). */
  function confirm(
    title: string,
    command: Command,
    clear?: () => void,
    danger = false,
  ) {
    return button(
      title,
      () =>
        Alert.alert(
          title + '?',
          'A mudança vale para toda a Casa · ' + data.name,
          [
            { text: 'Cancelar', style: 'cancel' },
            {
              text: 'Confirmar',
              onPress: () => {
                clear?.()
                save(command)
              },
            },
          ],
        ),
      false,
      danger,
    )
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
        television={television}
      />
    )
  }
  return (
    <>
      {fold(
        page.rename,
        <>
          {field(page.renameField, name, setName)}
          {confirm(page.renameSubmit, { action: 'renomear', name })}
        </>,
      )}
      {fold(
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
                <View key={member.person}>
                  {confirm(
                    page.removeLabel(member.name),
                    { action: 'tirar', person: member.person },
                    undefined,
                    true,
                  )}
                </View>
              )
            }
          />
          {data.others.map((member) => (
            <View key={member.person}>
              {confirm(page.add + ' · ' + member.name, {
                action: 'por',
                person: member.person,
              })}
            </View>
          ))}
        </>,
      )}
      {fold(
        'Acesso compartilhado',
        <>
          <Text className={label}>
            Use de 4 a 48 letras sem acentos, números ou hífens e senha de pelo
            menos 4 caracteres. Salvar encerra os acessos por senha.
          </Text>
          {data.access !== undefined && (
            <Text className={body}>{page.access(data.access)}</Text>
          )}
          <HouseholdSignIn
            setting
            field={(item, title) =>
              item === 'senha'
                ? field(title, password, setPassword, true)
                : field(title, identifier, setIdentifier)
            }
            submit={(title) =>
              confirm(title, { action: 'login', identifier, password }, () => {
                setPassword('')
                setIdentifier('')
              })
            }
          />
        </>,
      )}
      {fold(
        'Aparelhos',
        <DeviceList
          devices={data.devices.map((id) => ({ id }))}
          row={(_, suffix, command) => (
            <View key={command.device}>
              {confirm(
                'Desconectar ' +
                  suffix +
                  (command.device === id ? ' (este aparelho)' : ''),
                command,
                undefined,
                true,
              )}
            </View>
          )}
        />,
      )}
      {fold(
        'Serviços',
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
      )}
      {fold(
        page.debrid,
        <>
          {site(SERVICE_SITES.debrid(service as DebridService))}
          {data.status?.debrid && (
            <Text className={body}>
              {statusLine(data.status.debrid, {
                refused: DEBRID_STATUS.refused,
                active: (detail) =>
                  DEBRID_STATUS.active({ ...detail, account: 'da Casa' }),
              })}
            </Text>
          )}
          <DebridFields
            select={(_, options) =>
              options.map(([id, title]) =>
                button((id === service ? '✓ ' : '') + title, () =>
                  setService(id),
                ),
              )
            }
            secret={(title, limit) => field(title, key, setKey, true, limit)}
            submit={(title) =>
              confirm(title, { action: 'debrid', service, key }, () => {
                setKey('')
              })
            }
          />
          {data.service &&
            confirm(
              page.debridRemove,
              { action: 'debrid-remover' },
              undefined,
              true,
            )}
        </>,
      )}
      {fold(
        page.deepl,
        <>
          {site(SERVICE_SITES.deepl.signUp)}
          {site(SERVICE_SITES.deepl.key)}
          {data.status?.deepl && (
            <Text className={body}>
              {statusLine(data.status.deepl, DEEPL_STATUS)}
            </Text>
          )}
          {field(page.deeplKey, deeplKey, setDeeplKey, true, 200)}
          {confirm(page.deeplSave, { action: 'deepl', key: deeplKey }, () => {
            setDeeplKey('')
          })}
          {data.deepl &&
            confirm(
              page.deeplRemove,
              { action: 'deepl-remover' },
              undefined,
              true,
            )}
        </>,
      )}
      {fold(
        OPEN_SUBTITLES.title,
        <>
          <Text className={body}>{OPEN_SUBTITLES.lead}</Text>
          {site(SERVICE_SITES.openSubtitles)}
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
          {confirm(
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
          {data.openSubtitles &&
            confirm(
              OPEN_SUBTITLES.unlink,
              { action: 'opensubtitles-remover' },
              undefined,
              true,
            )}
        </>,
      )}
    </>
  )
}

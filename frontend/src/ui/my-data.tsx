import { AppLink, BusyLabel, Button } from './ds/button'
import { deleteAccount } from '#/content/people'
import { MutationForm, PostAnswers, ValidatedForm } from './post-form'
import {
  useId,
  type ReactNode,
  useEffect,
  useState,
  useSyncExternalStore,
  useRef,
} from 'react'
import type { AccountDeletion, RestoreReport } from '@filmes/engine'
import {
  ACCOUNT_DELETION_PAGE,
  type AccountDeletionError,
  MY_DATA_ZIP,
  myTastePath,
} from '#/content/paths'
import { longDate, YOU_BACK, shortDate } from './dates'
import { buttonClass, FIELD } from './ds/button-class'
import { Icon } from './ds/icons'
import { FieldLabel } from './ds/chip'
import { Screen, Panel } from './ds/page-head'
import { Alert, PlainNotice } from './ds/notice'
import { restoreSubmit } from '#/content/operations'
import {
  RESTORE_PATH,
  type RestoreRefusal,
  type StremioAnswer,
  stremioAction,
  stremioInstall,
  stremioManifest,
  tokenOfHash,
} from '#/content/person-action'
import { FilePicker } from './ds/file-picker'
import {
  MY_DATA_RESTORE,
  PUSH_SETTINGS as COPY,
  PUSH_OFFER,
} from './account-labels'
import type {
  PushDeviceView,
  PushSettingsView,
  StremioPanel,
  StremioQuestions,
} from '#/platform/push'
import {
  currentEndpoint,
  pushPermission,
  PushError,
  pushSupport,
  removeDevice,
  setKinds,
  turnOff,
  turnOn,
  type PushFailure,
  nextKinds,
  serverTakesPush,
  subscribedForLink,
  turnOnForLink,
  type PushLink,
} from './my-taste-queries'
import { stremioFormSubmit } from '#/content/people-mutations'
import { MutationForm as StremioMutationForm } from '#/ui/post-form'
import { useMutationSubmit } from './mutation-submit'
import { FoldSection } from './ds/fold-row'
import { openStorage } from './billboard-marks'
import { buttonVariants } from './session-actions'
import { useBlocker } from '@tanstack/react-router'
import { Sheet } from './ds/sheet'

// "Excluir minha conta" (#606), in the words of research #590.

const ACCOUNT_DELETION = {
  title: 'Excluir minha conta',
  link: 'Excluir minha conta',
  /** Its slip's stub on Meu gosto's Conta (#926). */
  zone: 'Zona de perigo',
  linkLead:
    'Apaga sua conta e seu gosto, sem volta. Antes de apagar, a página diz o que sai e o que fica por um tempo.',
  goesNow: 'Isto apaga agora, sem volta:',
  goes: [
    'sua conta e o login com o Google;',
    'seu gosto: Notas, Já vistos, Vetos, Declarados, histórico, listas, curtidas, comentários e quem você segue;',
    'as Pessoas que só você cuida e as Sessões que só você vê;',
    'a conexão com o Trakt.',
  ],
  keptPeople: (names: string) => `As Pessoas que só você cuida: ${names}.`,
  others:
    'Nas Sessões de outras pessoas, você aparece como "Pessoa excluída", sem suas reações e votos.',
  staysTitle: 'O que fica por um tempo:',
  backupsLabel: 'Cópias de segurança:',
  backups: (date: string) =>
    ` ficam até ${date}. Só servem para pôr o site de volta se ele quebrar, e aí sua conta é apagada de novo antes de o site voltar.`,
  externalLabel: 'Cópia fora do site:',
  external: ' apagada na madrugada seguinte.',
  notOursTitle: 'O que não depende de nós:',
  trakt:
    'o que já foi enviado ao seu Trakt fica na sua conta de lá; apague em trakt.tv se quiser.',
  again:
    'Se entrar de novo com o mesmo Google, você começa uma conta nova, vazia.',
  confirm: (handle: string) => `Para confirmar, digite ${handle}`,
  submit: 'Excluir minha conta',
  cancel: 'Cancelar',
  errors: {
    handle: 'O que você digitou não é o seu nome de usuário. Nada foi apagado.',
    indisponivel:
      'Este servidor ainda não exclui contas. Nada foi apagado; tente de novo mais tarde.',
    falha:
      'Não deu para excluir a conta. Nada foi apagado; tente de novo daqui a pouco.',
  },
  unavailable:
    'Este servidor ainda não exclui contas: os dados ainda moram no histórico do git. Tente de novo depois da mudança para o banco.',
} as const

// "Baixar meus dados" on Meu gosto (#605, LGPD art. 18).
const MY_DATA = {
  title: 'Seus dados',
  lead: 'Um ZIP com tudo o que a sua Conta guarda: as suas Pessoas, com os episódios vistos e os Favoritos, as Sessões que você vê, as suas Casas, os seus aparelhos e o que você escreveu. O site monta o arquivo na hora e não guarda cópia.',
  download: 'Baixar meus dados',
} as const

// "Excluir minha conta" (#606, research #590): what goes at once, what stays for a while (the backups, with the
// date), what is not ours (Trakt), and her handle typed to confirm. Success logs her out.

const panel = 'flex flex-col gap-sm'
const list = 'flex list-disc flex-col gap-xs pl-xl'

// Each wrong confirmation starts over, even when the URL already says erro=handle. Wait for navigation to finish
// before restoring the viewport.
function afterConfirmation(to: string, form: HTMLFormElement) {
  if (to !== `${ACCOUNT_DELETION_PAGE}?erro=handle`) return false
  return () => {
    form.reset()
    window.scrollTo({ top: 0, behavior: 'instant' })
  }
}

/** The confirmation page; `deletion` null when this server cannot delete
 * a Conta (the git store). */
export function AccountDeletionScreen({
  deletion,
  error,
}: {
  deletion: AccountDeletion | null
  error?: AccountDeletionError
}) {
  const errorId = useId()
  return (
    <Screen title={ACCOUNT_DELETION.title} back={YOU_BACK}>
      {deletion === null ? (
        <Alert>{ACCOUNT_DELETION.unavailable}</Alert>
      ) : (
        <>
          <section className={panel}>
            <p className="font-semibold">{ACCOUNT_DELETION.goesNow}</p>
            <ul className={list}>
              {ACCOUNT_DELETION.goes.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
            {deletion.people.length > 0 && (
              <p>{ACCOUNT_DELETION.keptPeople(deletion.people.join(', '))}</p>
            )}
            <p>{ACCOUNT_DELETION.others}</p>
          </section>
          <section className={panel}>
            <p className="font-semibold">{ACCOUNT_DELETION.staysTitle}</p>
            <ul className={list}>
              <li>
                <strong>{ACCOUNT_DELETION.backupsLabel}</strong>
                {ACCOUNT_DELETION.backups(longDate(deletion.backupsUntil))}
              </li>
              <li>
                <strong>{ACCOUNT_DELETION.externalLabel}</strong>
                {ACCOUNT_DELETION.external}
              </li>
            </ul>
          </section>
          <section className={panel}>
            <p className="font-semibold">{ACCOUNT_DELETION.notOursTitle}</p>
            <ul className={list}>
              <li>{ACCOUNT_DELETION.trakt}</li>
            </ul>
            <p>{ACCOUNT_DELETION.again}</p>
          </section>
          <PostAnswers onAnswer={afterConfirmation}>
            <MutationForm
              submit={(_, form) => {
                const confirm = form.get('confirmar')
                return deleteAccount({
                  data: { confirm: typeof confirm === 'string' ? confirm : '' },
                })
              }}
              className="flex flex-col gap-lg"
            >
              <FieldLabel
                label={ACCOUNT_DELETION.confirm(deletion.handle)}
                error={
                  error === undefined
                    ? undefined
                    : { id: errorId, text: ACCOUNT_DELETION.errors[error] }
                }
              >
                <input
                  name="confirmar"
                  required
                  autoComplete="off"
                  autoCapitalize="none"
                  spellCheck={false}
                  className={FIELD}
                  aria-invalid={error === 'handle'}
                  aria-describedby={error === undefined ? undefined : errorId}
                />
              </FieldLabel>
              <div className="flex flex-wrap gap-sm">
                <button
                  type="submit"
                  className={buttonClass({ variant: 'danger' })}
                >
                  <Icon name="trash" size={20} />
                  {ACCOUNT_DELETION.submit}
                </button>
                <AppLink
                  href={myTastePath('conta')}
                  className={buttonClass({ variant: 'secondary' })}
                >
                  {ACCOUNT_DELETION.cancel}
                </AppLink>
              </div>
            </MutationForm>
          </PostAnswers>
        </>
      )}
    </Screen>
  )
}

/** Meu gosto's way to the page: the last slip of its Conta, set apart
 * from the rest by a wider space (#926). */
export function DeleteAccountLink({ href }: { href: string }) {
  return (
    <div className="mt-2xl">
      <Panel
        id="excluir-conta"
        title={ACCOUNT_DELETION.zone}
        lead={ACCOUNT_DELETION.linkLead}
      >
        <AppLink
          href={href}
          className={buttonClass({
            variant: 'danger',
            className: 'self-start',
          })}
        >
          <Icon name="trash" size={20} />
          {ACCOUNT_DELETION.link}
        </AppLink>
      </Panel>
    </div>
  )
}

// "Restaurar de um pacote" (#642), under "Baixar meus dados": the upload, then what it would bring (nothing is
// written yet), then the confirm.

/** The order the preview lists what comes in. */
const KINDS = [
  'seen',
  'imports',
  'stated',
  'watchlist',
  'vetoes',
  'links',
  'groupPicks',
  'programs',
  'episodes',
  'favorites',
] as const

const sum = (counts: RestoreReport['added']) =>
  KINDS.reduce((total, kind) => total + counts[kind], 0)

/** What stays out of the package, one line per kind with why (#926). */
const ignoredLines = ({
  sessions,
  people,
  lists,
  social,
  households,
  devices,
}: RestoreReport['ignored']) => {
  const { ignored } = MY_DATA_RESTORE
  return [
    sessions > 0 ? ignored.sessions(sessions) : null,
    lists > 0 ? ignored.mine(lists) : null,
    people > 0 ? ignored.people(people) : null,
    social > 0 ? ignored.social(social) : null,
    households > 0 ? ignored.households(households) : null,
    devices > 0 ? ignored.devices(devices) : null,
  ].filter((line) => line !== null)
}

type PreviewProps = { token: string; report: RestoreReport }

/** What the package would bring, and the confirm. */
function Preview({ token, report }: PreviewProps) {
  const copy = MY_DATA_RESTORE
  const added = KINDS.filter((kind) => report.added[kind] > 0)
  const kept = sum(report.kept)
  const ignored = ignoredLines(report.ignored)
  return (
    <ValidatedForm
      submit={restoreSubmit}
      values={{ acao: 'confirmar', restaurar: token }}
      action={RESTORE_PATH}
      label={copy.previewTitle}
      className="flex flex-col gap-sm"
    >
      {(busy) => (
        <>
          <h3 className="font-display text-step-title-small">
            {copy.previewTitle}
          </h3>
          {!report.sameAccount && <p>{copy.fromOther(report.from)}</p>}
          {added.length > 0 ? (
            <ul className="list-disc pl-lg">
              {added.map((kind) => (
                <li key={kind}>{copy.counts[kind](report.added[kind])}</li>
              ))}
            </ul>
          ) : (
            <p>{copy.nothing}</p>
          )}
          {kept > 0 && <p className="text-ink-2">{copy.kept(kept)}</p>}
          {ignored.length > 0 && <Ignored lines={ignored} />}

          <div className="flex flex-wrap items-center gap-xs">
            {added.length > 0 && (
              <button
                type="submit"
                disabled={busy}
                className={buttonClass({ variant: 'secondary' })}
              >
                <BusyLabel
                  busy={busy}
                  label={copy.confirm}
                  pending={copy.restoring}
                />
              </button>
            )}
            <AppLink
              href={myTastePath('dados', 'meus-dados')}
              className={buttonClass({ variant: 'quiet' })}
            >
              {copy.cancel}
            </AppLink>
          </div>
        </>
      )}
    </ValidatedForm>
  )
}

/** What the package has that does not come back. */
function Ignored({ lines }: { lines: readonly string[] }) {
  return (
    <div className="flex flex-col gap-2xs text-ink-2">
      <p id="restauro-fora" className="font-semibold">
        {MY_DATA_RESTORE.ignored.title}
      </p>
      <ul aria-labelledby="restauro-fora" className="list-disc pl-lg">
        {lines.map((line) => (
          <li key={line}>{line}</li>
        ))}
      </ul>
    </div>
  )
}

/** The ZIP to send. */
function Upload({ refusal }: { refusal?: RestoreRefusal }) {
  const copy = MY_DATA_RESTORE
  return (
    <ValidatedForm
      submit={restoreSubmit}
      values={{ acao: 'previa' }}
      action={RESTORE_PATH}
      label={copy.title}
      upload
      className="flex flex-col gap-sm"
    >
      {(busy) => (
        <>
          <FilePicker
            name="pacote"
            label={copy.file.label}
            accept=".zip,application/zip"
            extensions={['.zip']}
            wrongType={copy.file.wrongType}
            copy={copy.file.copy}
            error={refusal && copy.refusals[refusal]}
          />
          <button
            type="submit"
            disabled={busy}
            className={buttonClass({
              variant: 'secondary',
              className: 'self-start',
            })}
          >
            <BusyLabel
              busy={busy}
              label={copy.preview}
              pending={copy.reading}
            />
          </button>
        </>
      )}
    </ValidatedForm>
  )
}

/** "Restaurar de um pacote": the preview of `token` when there is one,
 * else the upload, with what the last post did. */
export function RestorePackage({
  token,
  preview,
  done = false,
  refusal,
}: {
  token?: string
  /** What the package under `token` would bring; null once it is gone. */
  preview: RestoreReport | null
  done?: boolean
  refusal?: RestoreRefusal
}) {
  const copy = MY_DATA_RESTORE
  return (
    <div className="flex flex-col gap-sm border-t border-rule pt-lg">
      <h3 className="font-display text-step-title-small">{copy.title}</h3>
      <p className="text-ink-2">{copy.lead}</p>
      {done && <PlainNotice>{copy.done}</PlainNotice>}
      {refusal === 'expirou' && <Alert>{copy.refusals.expirou}</Alert>}
      {token !== undefined && preview !== null ? (
        <Preview token={token} report={preview} />
      ) : (
        <Upload refusal={refusal === 'expirou' ? undefined : refusal} />
      )}
    </div>
  )
}

/** Meu gosto's "Baixar meus dados" (#605): the ZIP of her Conta, which
 * `/meus-dados.zip` builds on the spot; `children` go under it (the
 * restore, #642). */
export function MyDataDownload({ children }: { children?: ReactNode }) {
  return (
    <Panel id="meus-dados" title={MY_DATA.title} lead={MY_DATA.lead}>
      <div className="flex flex-wrap items-center gap-xs">
        <AppLink
          href={MY_DATA_ZIP}
          download
          className={buttonClass({ variant: 'secondary' })}
        >
          {MY_DATA.download}
        </AppLink>
      </div>
      {children}
    </Panel>
  )
}

// Meu gosto's "Avisos neste aparelho" (#582, map #457): a switch for this browser, which asks the permission and
// subscribes it, and her list of browsers, each with "Tirar" and the Aviso kinds it takes. An iPhone in Safari is
// told to install the app first; a blocked permission, how to undo it. The browser calls are in `push-client.ts`.

/** This browser: still looking (before the JavaScript), push only once
 * installed, no push, blocked, or subscribed or not. */
type PushHere = 'checking' | 'install' | 'unsupported' | 'denied' | 'on' | 'off'

type Change = {
  onRemove: (endpoint: string) => void
  onKinds: (endpoint: string, kinds: string[] | null) => void
}

type PanelProps = Change & {
  view: PushSettingsView
  here: PushHere
  /** This browser's endpoint, when it is subscribed. */
  endpoint: string | null
  busy: boolean
  failure: PushFailure | null
  onSwitch: (on: boolean) => void
}

/** The section as it shows a state; `PushSettings` runs it. */
function PushSettingsPanel(props: PanelProps) {
  const { view, endpoint, busy, failure, onRemove, onKinds } = props
  return (
    <Panel id="avisos" title={COPY.title} lead={COPY.lead}>
      <HereSwitch
        here={view.ready ? props.here : 'unready'}
        busy={busy}
        onSwitch={props.onSwitch}
      />
      {failure && failure !== 'denied' && (
        <Alert>{COPY.failure[failure]}</Alert>
      )}
      <Devices
        view={view}
        endpoint={endpoint}
        busy={busy}
        onRemove={onRemove}
        onKinds={onKinds}
      />
    </Panel>
  )
}

const HERE_LINE = {
  install: COPY.install,
  unsupported: COPY.unsupported,
  denied: COPY.denied,
} as const

/** The switch, off and disabled while the server has no VAPID key
 * (`unready`, #922): it says so before any tap. */
function HereSwitch({
  here,
  busy,
  onSwitch,
}: Pick<PanelProps, 'busy' | 'onSwitch'> & { here: PushHere | 'unready' }) {
  if (here === 'install' || here === 'unsupported' || here === 'denied')
    return <Alert>{HERE_LINE[here]}</Alert>
  const on = here === 'on'
  return (
    <div className="flex items-center gap-lg">
      {/* A 44px tall target around the 28px drawn track (#922). */}
      <button
        type="button"
        role="switch"
        aria-checked={on}
        aria-label={COPY.switch}
        disabled={here === 'checking' || here === 'unready' || busy}
        onClick={() => onSwitch(!on)}
        className="group inline-flex h-touch w-14 shrink-0 cursor-pointer items-center justify-center disabled:cursor-default disabled:opacity-60"
      >
        <span
          aria-hidden
          className="inline-flex h-7 w-12 items-center rounded-pill border-(length:--border-width-stroke) border-ink bg-surface-2 p-0.5 group-aria-checked:bg-ink"
        >
          <span
            className={`size-5 rounded-pill bg-surface transition-transform ${on ? 'translate-x-5' : ''}`}
          />
        </span>
      </button>
      <p role="status" className="text-meta text-ink-2">
        <BusyLabel
          busy={busy}
          label={COPY.state[here]}
          pending={COPY.state.busy}
        />
      </p>
    </div>
  )
}

function Devices({
  view,
  endpoint,
  busy,
  onRemove,
  onKinds,
}: Change & Pick<PanelProps, 'view' | 'endpoint' | 'busy'>) {
  return (
    <div className="flex flex-col gap-md">
      <h3 className="font-display text-control font-bold">{COPY.devices}</h3>
      {view.devices.length === 0 ? (
        <p className="text-meta text-ink-2">{COPY.none}</p>
      ) : (
        // One row a device, split by a 1px rule, as the room's lists are:
        // no grey box around each (#1238).
        <ul className="flex flex-col border-y border-rule">
          {view.devices.map((device) => (
            <DeviceRow
              key={device.endpoint}
              device={device}
              all={view.kinds}
              here={device.endpoint === endpoint}
              busy={busy}
              onRemove={onRemove}
              onKinds={onKinds}
            />
          ))}
        </ul>
      )}
    </div>
  )
}

type RowProps = Change & {
  device: PushDeviceView
  all: ReadonlyArray<string>
  here: boolean
  busy: boolean
}

function DeviceRow({ device, all, here, busy, onRemove, onKinds }: RowProps) {
  const ticked = device.kinds === null ? null : new Set(device.kinds)
  const name = here ? `${device.device} (${COPY.here})` : device.device
  return (
    <li className="flex flex-col gap-xs border-rule py-md not-first:border-t">
      <div className="flex items-center justify-between gap-md">
        <p>
          <span className="font-bold">{name}</span>{' '}
          <span className="text-meta text-ink-2">
            {COPY.since(shortDate(device.createdOn))}
          </span>
        </p>
        <button
          type="button"
          disabled={busy}
          aria-label={COPY.removeLabel(device.device)}
          onClick={() => onRemove(device.endpoint)}
          className={buttonClass({ variant: 'quiet' })}
        >
          {COPY.remove}
        </button>
      </div>
      <fieldset className="flex flex-wrap gap-x-xl gap-y-sm">
        <legend className="sr-only">{COPY.kindsLabel(device.device)}</legend>
        {all.map((kind) => (
          <label
            key={kind}
            className="flex min-h-touch cursor-pointer items-center gap-md"
          >
            <input
              type="checkbox"
              disabled={busy}
              checked={ticked === null || ticked.has(kind)}
              onChange={(event) =>
                onKinds(
                  device.endpoint,
                  nextKinds(all, device.kinds, kind, event.target.checked),
                )
              }
              className="size-5 shrink-0 accent-ink"
            />
            <span>{COPY.kinds[kind] ?? kind}</span>
          </label>
        ))}
      </fieldset>
    </li>
  )
}

type Here = { here: PushHere; endpoint: string | null }

/** This browser, as the page finds it once the JavaScript is in. */
async function lookHere(): Promise<Here> {
  const support = pushSupport()
  if (support !== 'ok') return { here: support, endpoint: null }
  if (pushPermission() === 'denied') return { here: 'denied', endpoint: null }
  const endpoint = await currentEndpoint()
  return { here: endpoint === null ? 'off' : 'on', endpoint }
}

/** Her browsers after the change, or why it did not go; then this browser
 * as it is now (`before` when it cannot be read). */
const changed = (call: () => Promise<PushSettingsView>, before: Here) =>
  call()
    .then(
      (view) => ({ view }),
      (error: unknown) => ({
        failure:
          error instanceof PushError ? error.reason : ('failed' as const),
      }),
    )
    // Only after the change: it is what moves this browser on or off.
    .then((outcome) =>
      lookHere()
        .catch(() => before)
        .then((found) => ({ outcome, found })),
    )

/** Meu gosto's section, run against the browser; `initial` is null when
 * the engine could not read her browsers. */
export function PushSettings({
  initial,
}: {
  initial: PushSettingsView | null
}) {
  const [view, setView] = useState(initial)
  const [state, setState] = useState<Here>({
    here: 'checking',
    endpoint: null,
  })
  const [busy, setBusy] = useState(false)
  const [failure, setFailure] = useState<PushFailure | null>(null)

  useEffect(() => {
    lookHere().then(setState, () =>
      setState({ here: 'unsupported', endpoint: null }),
    )
  }, [])

  if (view === null) return <Alert>{COPY.unavailable}</Alert>

  const act = (call: () => Promise<PushSettingsView>) => {
    setBusy(true)
    setFailure(null)
    void changed(call, state).then(({ outcome, found }) => {
      if ('failure' in outcome) setFailure(outcome.failure)
      else setView(outcome.view)
      setState(found)
      setBusy(false)
    })
  }

  // Subscribed for another Pessoa (a shared phone) is off for her: turning
  // it on moves it to her (#578).
  const listed = view.devices.some((d) => d.endpoint === state.endpoint)
  return (
    <PushSettingsPanel
      view={view}
      here={state.here === 'on' && !listed ? 'off' : state.here}
      endpoint={state.endpoint}
      busy={busy}
      failure={failure}
      onSwitch={(on) => act(on ? turnOn : turnOff)}
      onRemove={(endpoint) =>
        act(() =>
          endpoint === state.endpoint ? turnOff() : removeDevice(endpoint),
        )
      }
      onKinds={(endpoint, kinds) => act(() => setKinds(endpoint, kinds))}
    />
  )
}

/** The Stremio add-on (#698): her ficha and the next-day question. */
const STREMIO = {
  title: 'Stremio',
  lead: 'Um add-on só seu. No Stremio aparecem os filmes que o filmes recomenda, os da Sessão de hoje e os da sua lista. Se abrir um filme por ali, no dia seguinte o filmes pergunta se você viu.',
  trakt:
    'Para não precisar responder, ligue o Trakt no Stremio (Configurações, Trakt) e conecte o mesmo Trakt aqui. O filmes vê no histórico o que você terminou.',
  /** On another Pessoa's page (#1101): the Dono reads about her, in the
   * third person, by her name. */
  of: {
    lead: (name: string) =>
      `Um add-on de ${name}. No Stremio aparecem os filmes que o filmes recomenda, os da Sessão de hoje e os da lista de ${name}. Se abrir um filme por ali, no dia seguinte o filmes pergunta se viu.`,
    trakt: (name: string) =>
      `Para ${name} não precisar responder, ligue o Trakt no Stremio de ${name} (Configurações, Trakt) e conecte o mesmo Trakt aqui. O filmes vê no histórico o que ${name} terminou.`,
    ask: (name: string, title: string, when: string) =>
      `${name} viu ${title} ${when}?`,
  },
  connected: (since: string) => `Conectado desde ${since}.`,
  disconnected: 'Ainda não conectado.',
  connect: 'Conectar ao Stremio',
  renew: 'Gerar um link novo',
  renewHint: 'O link antigo para de funcionar.',
  disconnect: 'Desconectar',
  otherOwner: 'Cada Dono conecta o próprio Stremio, em Meu gosto.',
  link: {
    title: 'Seu link do Stremio',
    install: 'Instalar no Stremio',
    copyLabel: 'Endereço do add-on',
    once: 'Este link só aparece agora. Guarde-o ou instale já; se perder, gere um novo.',
    noScript: 'Ative o JavaScript para ver o link.',
  },
  question: {
    title: 'Abriu no Stremio',
    ask: (title: string, when: string) => `Você viu ${title} ${when}?`,
    yesterday: 'ontem',
    on: (day: string) => `em ${day}`,
    rate: 'Dê uma nota',
    rating: 'Nota de 1 a 10',
    submit: 'Salvar',
    notSeen: 'Não vi',
    formLabel: (title: string) => `Se viu ${title}`,
  },
}

/** What the page says after a post (`?stremio=`). */
const STREMIO_ANSWERS = {
  conectado: 'Stremio conectado. Instale o add-on pelo link abaixo.',
  desconectado: 'Stremio desconectado. O link parou de funcionar.',
  respondido: 'Nota salva. O filme entrou nos Já vistos.',
  'nao-viu': 'Anotado. O filmes não pergunta mais desse filme.',
  'outra-dona': STREMIO.otherOwner,
  'sem-pergunta': 'Essa pergunta já foi respondida.',
  indisponivel: 'Não deu para salvar agora. Tente de novo daqui a pouco.',
  falha: 'Não deu para salvar. O erro ficou registrado.',
} satisfies Record<StremioAnswer, string>

/** The answers that are good news. */
const STREMIO_DONE: ReadonlySet<StremioAnswer> = new Set<StremioAnswer>([
  'conectado',
  'desconectado',
  'respondido',
  'nao-viu',
])

// The Stremio add-on (#698): her ficha, which connects, makes a new link or disconnects, and the Perguntas do Stremio
// ("Você viu X ontem?"), on her page and on the home.

/** What the last post did. */
function Answer({ answer }: { answer?: StremioAnswer }) {
  if (answer === undefined) return null
  return STREMIO_DONE.has(answer) ? (
    <PlainNotice>{STREMIO_ANSWERS[answer]}</PlainNotice>
  ) : (
    <Alert>{STREMIO_ANSWERS[answer]}</Alert>
  )
}

/** The day before `today`, both `YYYY-MM-DD`. */
const yesterdayOf = (today: string) =>
  new Date(Date.parse(today) - 86_400_000).toISOString().slice(0, 10)

type QuestionProps = {
  slug: string
  name?: string
  film: string
  title: string
  when: string
  back: 'inicio' | 'pagina'
}

/** One question: a Nota from 1 to 10, or "Não vi". */
function Question({ slug, name, film, title, when, back }: QuestionProps) {
  const { question } = STREMIO
  const { onSubmit, busy } = useMutationSubmit()
  return (
    <li className="flex flex-col gap-sm border-rule py-sm not-first:border-t">
      <p>
        <span className="font-semibold">
          {name === undefined
            ? question.ask(title, when)
            : STREMIO.of.ask(name, title, when)}
        </span>{' '}
        {question.rate}
      </p>
      <StremioMutationForm
        submit={stremioFormSubmit}
        values={{ acao: 'responder', filme: film, voltar: back }}

        action={stremioAction(slug)}
        aria-label={question.formLabel(title)}
        onSubmit={onSubmit}
        className="flex flex-wrap items-end gap-sm"
      >
        <FieldLabel label={question.rating}>
          <select name="nota" defaultValue="8" className={`${FIELD} w-24`}>
            {Array.from({ length: 10 }, (_, i) => String(10 - i)).map((n) => (
              <option key={n} value={n}>
                {n}
              </option>
            ))}
          </select>
        </FieldLabel>
        <Button type="submit" variant="primary" disabled={busy !== null}>
          {question.submit}
        </Button>
        <Button
          type="submit"
          variant="secondary"
          name="nao-vi"
          value="sim"
          disabled={busy !== null}
        >
          {question.notSeen}
        </Button>
      </StremioMutationForm>
    </li>
  )
}

/** Her open Perguntas do Stremio, the latest first; nothing without one.
 * `back`: where the answer comes back to. */
function StremioQuestionList({
  slug,
  name,
  questions,
  back,
}: {
  slug: string
  name?: string
  questions: StremioQuestions
  back: 'inicio' | 'pagina'
}) {
  if (questions.list.length === 0) return null
  const yesterday = yesterdayOf(questions.today)
  const year = Number(questions.today.slice(0, 4))
  return (
    <ul className="flex flex-col">
      {questions.list.map((q) => (
        <Question
          key={`${q.film}-${q.date}`}
          slug={slug}
          name={name}
          film={q.film}
          title={q.year === null ? q.title : `${q.title} (${q.year})`}
          when={
            q.date === yesterday
              ? STREMIO.question.yesterday
              : STREMIO.question.on(shortDate(q.date, year))
          }
          back={back}
        />
      ))}
    </ul>
  )
}

/** The home's card of her Perguntas do Stremio; nothing without one. */
export function StremioReminder({
  slug,
  questions,
  answer,
}: {
  slug: string
  questions: StremioQuestions
  answer?: StremioAnswer
}) {
  if (questions.list.length === 0 && answer === undefined) return null
  return (
    <section
      id="stremio"
      aria-labelledby="stremio-perguntas"
      className="flex scroll-mt-2xl flex-col gap-md rounded-card border border-rule bg-surface p-xl"
    >
      <h2 id="stremio-perguntas" className="font-display text-title">
        {STREMIO.question.title}
      </h2>
      <Answer answer={answer} />
      <StremioQuestionList slug={slug} questions={questions} back="inicio" />
    </section>
  )
}

type NewLinkValue = { readonly origin: string; readonly token: string }

/** The last token a page's fragment brought: the page then puts the
 * fragment back to `#stremio`, and the link stays on screen. */
let fragmentLink: NewLinkValue | null = null

const newLink = (): NewLinkValue | null => {
  const token = tokenOfHash(window.location.hash)
  if (token !== null && token !== fragmentLink?.token)
    fragmentLink = { origin: window.location.origin, token }
  return fragmentLink
}

const noSubscription = () => () => {}

/** The link the connect just made, from the page's fragment: shown once,
 * then the fragment goes back to `#stremio`. Before the JavaScript, a line
 * that asks for it. */
function NewLink({ fresh }: { fresh: boolean }) {
  const stored = useSyncExternalStore(noSubscription, newLink, () => null)
  // Only on the answer of a connect (`?stremio=conectado`).
  const link = fresh ? stored : null
  useEffect(() => {
    if (link === null) return
    window.history.replaceState(
      window.history.state,
      '',
      `${window.location.pathname}${window.location.search}#stremio`,
    )
  }, [link])
  if (link === null)
    return fresh ? (
      <noscript>
        <p className="text-meta text-ink-2">{STREMIO.link.noScript}</p>
      </noscript>
    ) : null
  const manifest = stremioManifest(link.origin, link.token)
  return (
    <div className="flex flex-col gap-sm rounded-rail bg-surface-2 p-md">
      <p className="font-display text-field-label">{STREMIO.link.title}</p>
      <AppLink
        href={stremioInstall(link.origin, link.token)}
        className={buttonClass({
          variant: 'primary',
          className: 'self-start',
        })}
      >
        {STREMIO.link.install}
      </AppLink>
      <FieldLabel label={STREMIO.link.copyLabel}>
        <input
          readOnly
          value={manifest}
          className={`${FIELD} w-full`}
          onFocus={(event) => event.currentTarget.select()}
        />
      </FieldLabel>
      <p className="text-meta text-ink-2">{STREMIO.link.once}</p>
    </div>
  )
}

/** A plain POST of her ficha: the connect comes back with the link in
 * the fragment, which a page load reads. */
function PlainForm({
  slug,
  action,
  children,
}: {
  slug: string
  action: 'conectar' | 'desconectar'
  children: ReactNode
}) {
  return (
    <StremioMutationForm
      submit={stremioFormSubmit}
      values={{ acao: action }}
      action={stremioAction(slug)}
    >
      {children}
    </StremioMutationForm>
  )
}

type StremioSectionProps = {
  slug: string
  /** Her name on another Pessoa's page (#1101): the ficha talks about
   * her; absent on her own (Meu gosto), where it talks to her. */
  name?: string
  panel: StremioPanel | null
  answer?: StremioAnswer
  /** A child's page (#1299): the ficha folded while not connected, since
   * the add-on is seldom hers to set up. */
  folded?: boolean
}

/** Her own ficha's controls: whether she is connected, the link right
 * after connecting (`fresh`), Conectar or a new link and Desconectar, the
 * Trakt help and her questions. */
function StremioControls({
  slug,
  name,
  panel,
  fresh,
}: {
  slug: StremioSectionProps['slug']
  name: StremioSectionProps['name']
  panel: NonNullable<StremioSectionProps['panel']>
  fresh: boolean
}) {
  const year =
    panel.since === null ? undefined : Number(panel.since.slice(0, 4))
  return (
    <>
      <p>
        {panel.connected && panel.since !== null
          ? STREMIO.connected(shortDate(panel.since, year))
          : STREMIO.disconnected}
      </p>
      <NewLink fresh={fresh} />
      <div className="flex flex-wrap items-start gap-sm">
        <PlainForm slug={slug} action="conectar">
          {/* Secondary even before she connects: on another Pessoa's page
              the one velvet is the Próximo passo (The One Velvet Rule,
              #1214, #1350). */}
          <Button
            type="submit"
            variant="secondary"
            aria-describedby={panel.connected ? 'stremio-renovar' : undefined}
          >
            {panel.connected ? STREMIO.renew : STREMIO.connect}
          </Button>
        </PlainForm>
        {panel.connected && (
          <PlainForm slug={slug} action="desconectar">
            <Button type="submit" variant="secondary">
              {STREMIO.disconnect}
            </Button>
          </PlainForm>
        )}
      </div>
      {panel.connected && (
        <p id="stremio-renovar" className="text-meta text-ink-2">
          {STREMIO.renewHint}
        </p>
      )}
      <p className="text-meta text-ink-2">
        {name === undefined ? STREMIO.trakt : STREMIO.of.trakt(name)}
      </p>
      <StremioQuestionList
        slug={slug}
        name={name}
        questions={panel.questions}
        back="pagina"
      />
    </>
  )
}

/** Her Stremio ficha on her page: whether she is connected, the link
 * right after connecting, "Conectar ao Stremio" or a new link and
 * "Desconectar", the Trakt help, and her questions. `panel` null: the
 * engine cannot run here, no ficha. */
export function StremioSection({
  slug,
  name,
  panel,
  answer,
  folded = false,
}: StremioSectionProps) {
  if (panel === null) return null
  if (folded && !panel.connected && answer === undefined)
    return (
      <FoldSection
        id="stremio"
        title={STREMIO.title}
        summary={STREMIO.disconnected}
        open={false}
      >
        <StremioBody
          slug={slug}
          name={name}
          panel={panel}
          answer={answer}
          lead={name === undefined ? STREMIO.lead : STREMIO.of.lead(name)}
        />
      </FoldSection>
    )
  return (
    // The stub of every slip of Meu gosto (#926); its id is the page's
    // `#stremio`.
    <Panel
      id="stremio"
      title={STREMIO.title}
      lead={name === undefined ? STREMIO.lead : STREMIO.of.lead(name)}
    >
      <StremioBody slug={slug} name={name} panel={panel} answer={answer} />
    </Panel>
  )
}

/** What the ficha holds under its title, open or folded. */
function StremioBody({
  slug,
  name,
  panel,
  answer,
  lead,
}: Omit<StremioSectionProps, 'panel' | 'folded'> & {
  panel: StremioPanel
  /** In the fold, which has no lead of its own. */
  lead?: string
}) {
  return (
    <>
      {lead !== undefined && <p className="text-ink-2">{lead}</p>}
      <Answer answer={answer} />
      {panel.editable ? (
        <StremioControls
          slug={slug}
          name={name}
          panel={panel}
          fresh={answer === 'conectado'}
        />
      ) : (
        <p className="text-ink-2">{STREMIO.otherOwner}</p>
      )}
    </>
  )
}

// The Session link's "Quer um lembrete amanhã pra dar a nota?" (#583, map #457): after a Presente sends her Votos and
// on Hoje é este. "Quero" asks the permission and subscribes this browser for the Presente the link chose; "Agora
// não" hides it for this Session on this browser. Nothing shows where the browser has no push, the permission is
// blocked, the server has no VAPID key (#922), or this browser already takes Avisos for her.

/** The card's state once it shows: the question, the wait after "Quero",
 * or done. */
type PushOfferState = 'ask' | 'busy' | 'done'

type PushOfferPanelProps = {
  state: PushOfferState
  /** Why "Quero" did not go: no VAPID key on the server, or anything else. */
  failure: 'off' | 'failed' | null
  onYes: () => void
  onLater: () => void
}

/** The card as it shows a state; `PushOffer` runs it. */
function PushOfferPanel({
  state,
  failure,
  onYes,
  onLater,
}: PushOfferPanelProps) {
  return (
    <aside
      aria-labelledby="lembrete-amanha"
      className="flex flex-col gap-sm rounded-md border border-line bg-raised p-lg"
    >
      <h2 id="lembrete-amanha" className="text-title-s">
        {PUSH_OFFER.title}
      </h2>
      {state === 'done' ? (
        <p role="status" className="text-fg-2">
          {PUSH_OFFER.done}
        </p>
      ) : (
        <>
          <p className="max-w-[60ch] text-pretty text-fg-2">
            {PUSH_OFFER.lead}
          </p>
          {failure && <Alert>{PUSH_OFFER.failure[failure]}</Alert>}
          <div className="flex flex-wrap items-center gap-md">
            <button
              type="button"
              disabled={state === 'busy'}
              onClick={onYes}
              className={buttonVariants({ variant: 'option' })}
            >
              <BusyLabel
                busy={state === 'busy'}
                label={PUSH_OFFER.yes}
                pending={PUSH_OFFER.busy}
              />
            </button>
            <button
              type="button"
              disabled={state === 'busy'}
              onClick={onLater}
              className={buttonVariants({ variant: 'link' })}
            >
              {PUSH_OFFER.later}
            </button>
          </div>
        </>
      )}
    </aside>
  )
}

const laterKey = (session: string) => `filmes:lembrete-agora-nao:${session}`

// Storage can be missing or refuse (a private window, the T3 frame): then "Agora não" hides it only until the page
// reloads.
function saidLater(session: string): boolean {
  try {
    return openStorage()?.getItem(laterKey(session)) != null
  } catch {
    return false
  }
}

function sayLater(session: string) {
  try {
    openStorage()?.setItem(laterKey(session), '1')
  } catch {
    // A full storage keeps nothing either.
  }
}

/** Whether the card may show on this browser for her. */
async function offered(link: PushLink): Promise<boolean> {
  if (saidLater(link.sessao)) return false
  if (pushSupport() !== 'ok' || pushPermission() === 'denied') return false
  if (!(await serverTakesPush())) return false
  return !(await subscribedForLink(link))
}

/** The card, run against the browser; hidden until it knows it may show. */
export function PushOffer({ link }: { link: PushLink }) {
  const [state, setState] = useState<PushOfferState | 'hidden'>('hidden')
  const [failure, setFailure] = useState<'off' | 'failed' | null>(null)
  const { sessao, chave, presente } = link

  useEffect(() => {
    let live = true
    offered({ sessao, chave, presente }).then(
      (show) => live && show && setState('ask'),
      () => {},
    )
    return () => {
      live = false
    }
  }, [sessao, chave, presente])

  if (state === 'hidden') return null
  const yes = () => {
    setState('busy')
    setFailure(null)
    turnOnForLink(link).then(
      () => setState('done'),
      (error: unknown) => {
        const reason = error instanceof PushError ? error.reason : 'failed'
        if (reason === 'denied') return setState('hidden')
        setFailure(reason)
        setState('ask')
      },
    )
  }
  return (
    <PushOfferPanel
      state={state}
      failure={failure}
      onYes={yes}
      onLater={() => {
        sayLater(sessao)
        setState('hidden')
      }}
    />
  )
}

// Leaving an editor with changes not saved (#968), asked in the room's sheet instead of the browser's `confirm`
// (#1044): "Continuar editando" keeps her on the page, "Sair sem salvar" goes where the link went. A reload or a
// closed tab is still the browser's question (`useBeforeUnload` of `leave-guard.ts`): a page cannot draw that one.

export type LeaveWords = {
  title: string
  description: string
  stay: string
  leave: string
}

/** The sheet: the question, and the two ways out. */
function LeaveSheet({
  open,
  words,
  onStay,
  onLeave,
}: {
  open: boolean
  words: LeaveWords
  onStay: () => void
  onLeave: () => void
}) {
  return (
    <Sheet
      open={open}
      onClose={onStay}
      title={words.title}
      description={words.description}
      footer={
        <div className="flex flex-wrap justify-end gap-3">
          <Button variant="secondary" onClick={onLeave}>
            {words.leave}
          </Button>
          <Button onClick={onStay}>{words.stay}</Button>
        </div>
      }
    >
      {null}
    </Sheet>
  )
}

/** The route's side, as `useLeaveQuestion`: `onUnsaved` goes to the
 * piece, which says whether it holds changes not saved; an app link to
 * another page then opens `sheet` first. A link to the same page (a
 * filter, a search) stays and keeps the changes. */
export function useLeaveSheet(words: LeaveWords) {
  const unsaved = useRef(false)
  const blocker = useBlocker({
    shouldBlockFn: ({ current, next }) =>
      unsaved.current && next.pathname !== current.pathname,
    enableBeforeUnload: false,
    withResolver: true,
  })
  const onUnsaved = (value: boolean) => {
    unsaved.current = value
  }
  const asking = blocker.status === 'blocked'
  const sheet = (
    <LeaveSheet
      open={asking}
      words={words}
      onStay={() => {
        if (asking) blocker.reset()
      }}
      onLeave={() => {
        if (asking) blocker.proceed()
      }}
    />
  )
  return { onUnsaved, sheet }
}

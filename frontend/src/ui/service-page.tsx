import { SERVICE_NAMES, type ServiceId } from '@filmes/engine/service-ids'
import {
  asksPassword,
  CONSENTS,
  isConnectable,
  MAL_EXPORT,
  SERVICES_WORDS as COPY,
  takesFile,
  waitingWords,
  type AskedView,
  type ConnectableService,
  type Consent as ServiceConsent,
  type ServiceError,
  type ServiceNotice,
  type ServiceView,
  type WaitingView,
} from '@filmes/finder/service-connections'
import { useRouter } from '@tanstack/react-router'
import { useEffect, useId, useRef, useState, type ReactNode } from 'react'
import {
  connectPath,
  disconnectPath,
  servicePath,
  SERVICES_ANSWER,
  SERVICES_CREATE,
  SERVICES_DISMISS,
  SERVICES_SYNC,
  SERVICES_UNDO,
} from '#/content/connected-services'
import { sourcePath } from '#/content/gallery-search'
import { MY_TASTE, titlePath } from '#/content/paths'
import type { ServicesPageView } from '#/platform/service-pages'
import { dateTime } from './dates'
import { AppLink, FormButton } from './ds/button'
import { buttonClass } from './ds/button-class'
import { FoldRow } from './ds/fold-row'
import { Modal } from './ds/modal'
import { Alert, Notice, PlainNotice } from './ds/notice'
import { PageHeader } from './ds/page-header'
import { Panel } from './ds/panel'
import { RowArrow } from './ds/row-arrow'
import { ReportProblem } from './report-button'
import { Checkbox } from './shadcn/checkbox'
import { Input } from './shadcn/input'
import { Label } from './shadcn/label'

// `/servicos` (#4196): every connected service in one place. A panel each: what it gives and gets and the yes to it, the last
// sync, a deletion that stopped and waits for her, what the Finder sent and may undo, what found no place, and the way out. The
// words and what is true of each are `@filmes/finder/service-connections`, which the app will share (#4231).

const at = (ms: number) => dateTime(new Date(ms).toISOString())

export function ServicesScreen({
  page,
  service,
  notice,
  error,
  inApp = false,
  fromApp = false,
}: {
  page: ServicesPageView
  /** The one she came for: its form is open, and what happened is said there. */
  service?: ServiceId | undefined
  notice?: ServiceNotice | undefined
  error?: ServiceError | undefined
  /** She is in the app shell, with the way back. */
  inApp?: boolean
  /** The Finder on her phone opened the page, and she goes back to it. */
  fromApp?: boolean
}) {
  const services = page.status === 'open' ? page.services : []
  const used = services.filter(({ way }) => way !== 'file')
  const writes = used.find(({ way }) => way === 'write')
  const lead = !writes
    ? COPY.lead
    : used.some(({ way }) => way === 'both')
      ? COPY.leadBut(SERVICE_NAMES[writes.service])
      : COPY.leadWrite
  const body = (
    <main
      className={`mx-auto flex w-full max-w-page flex-col gap-6 px-gutter min-[900px]:pt-6 ${inApp ? 'pt-2' : 'pt-6'}`}
    >
      <PageHeader
        title={COPY.title}
        back={
          inApp
            ? { href: `${MY_TASTE}/importar`, label: 'Importar e exportar' }
            : undefined
        }
      />
      {fromApp && (
        <a
          href="finder://voce/servicos"
          className={buttonClass({ variant: 'secondary' })}
        >
          Voltar ao Finder
        </a>
      )}
      {page.status === 'login' ? (
        <div className="flex flex-col items-start gap-3 text-body-m">
          <p>{COPY.login}</p>
          <a href="/auth/google" className={buttonClass()}>
            {COPY.google}
          </a>
        </div>
      ) : (
        <p className="text-body-m text-fg-2">
          {page.child ? COPY.child : lead}
        </p>
      )}
      {services.map((view) => (
        <ServicePanel
          key={view.service}
          view={view}
          child={page.status === 'open' && page.child}
          open={view.service === service}
          wrong={
            view.service === service && isFormError(error) ? error : undefined
          }
          dismissing={view.service === service && notice === 'dispensado'}
        >
          {view.service === service && error && !isFormError(error) && (
            <Alert>{COPY.errors[error](SERVICE_NAMES[service])}</Alert>
          )}
          {view.service === service &&
            !error &&
            notice &&
            // The panel says what it left there.
            !(notice === 'desfeito' && view.undo?.stayed) && (
              <Notice tone="ok">{COPY.notices[notice]}</Notice>
            )}
        </ServicePanel>
      ))}
      {used.length > 0 && (
        <p className="text-caption text-fg-2">
          {COPY.notEndorsed(used.map(({ service }) => SERVICE_NAMES[service]))}
        </p>
      )}
    </main>
  )
  if (inApp) return body
  return (
    <div className="flex min-h-dvh flex-col">
      {body}
      <ReportProblem />
    </div>
  )
}

/** What she left wrong in the form that connects, said by its own field. */
const FORM_ERRORS = ['consentimento', 'dados', 'senha'] as const
type FormError = (typeof FORM_ERRORS)[number]
const isFormError = (error: ServiceError | undefined): error is FormError =>
  (FORM_ERRORS as readonly unknown[]).includes(error)

/** What the panel's corner says of it. */
const standing = ({ connected, way }: ServiceView) => {
  if (connected) return COPY.connected
  return way === 'file' ? COPY.onlyFile : undefined
}

function ServicePanel({
  view,
  child,
  open,
  wrong,
  dismissing,
  children,
}: {
  view: ServiceView
  child: boolean
  open: boolean
  wrong: FormError | undefined
  /** She is going through the titles that wait. */
  dismissing: boolean
  /** What her last form about it did. */
  children: ReactNode
}) {
  const { service, way, connected, remains, waiting, undo } = view
  const name = SERVICE_NAMES[service]
  const offer = !connected &&
    !child &&
    isConnectable(service) &&
    way !== 'file' && (
      <Offer service={service} way={way} open={open} wrong={wrong} />
    )
  return (
    <Panel id={service} title={name} aside={standing(view)}>
      <div className="flex flex-col items-start gap-3 text-body-m">
        {children}
        {/* A child's syncs nothing: only the way out is left. */}
        {connected && !child && way !== 'file' && (
          <Connected view={view} way={way} wrong={wrong} />
        )}
        {remains ? (
          <Remains service={service} way={way}>
            {offer}
          </Remains>
        ) : (
          offer
        )}
        {takesFile(view) && !child && <FileWay view={view} />}
        {waiting.length > 0 && <Waiting view={view} open={dismissing} />}
        {connected && isConnectable(service) && (
          <Leaving service={service} undo={undo} child={child} />
        )}
      </div>
    </Panel>
  )
}

/** What a service she has not connected gives, and the form that connects it. */
function Offer({
  service,
  way,
  open,
  wrong,
}: {
  service: ConnectableService
  way: 'both' | 'write'
  open: boolean
  wrong: FormError | undefined
}) {
  return (
    <>
      <p>{COPY.offer(service)}</p>
      <Consent
        service={service}
        way={way}
        label={COPY.connect(SERVICE_NAMES[service])}
        open={open}
        wrong={wrong}
        // Its file waits for the connection, so this is the first button.
        lead={way === 'write'}
      />
    </>
  )
}

/** What is left here of a service she disconnected, and the way to erase it,
 * after the one to connect again (#5146). */
function Remains({
  service,
  way,
  children,
}: Pick<ServiceView, 'service' | 'way'> & { children: ReactNode }) {
  const name = SERVICE_NAMES[service]
  return (
    <>
      <PlainNotice>
        {way === 'write' ? COPY.remainsWrite(name) : COPY.remains(name)}
      </PlainNotice>
      {children}
      <Post
        action={disconnectPath(service)}
        label={way === 'write' ? COPY.eraseWrite : COPY.erase(name)}
      />
    </>
  )
}

/** The way out of a service, with what goes with it. */
function Leaving({
  service,
  undo,
  child,
}: {
  service: ConnectableService
  undo: ServiceView['undo']
  child: boolean
}) {
  const name = SERVICE_NAMES[service]
  const { differs, leaving }: ServiceConsent = CONSENTS[service]
  return (
    <div className="flex flex-col items-start gap-2">
      {undo && undo.changes > 0 && <p>{COPY.undoEnds(name)}</p>}
      {differs && !child && <p className="text-caption text-fg-2">{differs}</p>}
      <Post action={disconnectPath(service)} label={COPY.disconnect(name)} />
      <p className="text-caption text-fg-2">{leaving}</p>
    </div>
  )
}

/** A form of one button; `service` names it on the screen's own addresses. */
function Post({
  action,
  label,
  service,
}: {
  action: string
  label: string
  service?: ServiceId
}) {
  return (
    <form action={action} method="post">
      {service && <input type="hidden" name="servico" value={service} />}
      <FormButton type="submit" variant="option">
        {label}
      </FormButton>
    </form>
  )
}

/** When it last synced, or that it does now, and what came of it. */
function Progress({
  view,
  way,
  still,
}: {
  view: ServiceView
  way: 'both' | 'write'
  still: boolean
}) {
  const { service, titles, own, counted, syncing, syncedAt, sends } = view
  const name = SERVICE_NAMES[service]
  return (
    <div role="status" className="flex flex-col gap-1">
      {syncing && !still ? (
        <p>{COPY.syncing[way]}</p>
      ) : (
        <p>
          {syncedAt === null ? COPY.never[way] : COPY.last[way](at(syncedAt))}
        </p>
      )}
      {titles > 0 && <p>{COPY.brought(titles, name)}</p>}
      {sends && sends.left > 0 && <p>{COPY.sends.left(sends.left)}</p>}
      {own > 0 && <p className="text-fg-2">{COPY.own(own)}</p>}
      {counted > 0 && (
        <p className="text-fg-2">{COPY.counted(counted, name)}</p>
      )}
    </div>
  )
}

/** The day its grant ends; near it, the way to connect again. */
function Ending({
  view: { service, endsAt, endsSoon },
  way,
  wrong,
}: {
  view: ServiceView
  way: 'both' | 'write'
  wrong: FormError | undefined
}) {
  const name = SERVICE_NAMES[service]
  if (endsAt === null) return null
  if (!endsSoon)
    return <p className="text-fg-2">{COPY.endsAt(name, at(endsAt))}</p>
  if (!isConnectable(service)) return null
  return (
    <>
      <Notice tone="alert">{COPY.endsSoon(name, at(endsAt))}</Notice>
      <Consent
        service={service}
        way={way}
        label={COPY.again(name)}
        open={wrong !== undefined}
        wrong={wrong}
      />
    </>
  )
}

/** The way to sync now, and that the last one failed. */
function SyncNow({ view, way }: { view: ServiceView; way: 'both' | 'write' }) {
  const { service, failed, sends } = view
  const words = way === 'write' ? COPY.failedWrite : COPY.failed
  return (
    <>
      {failed && <Alert>{words(SERVICE_NAMES[service])}</Alert>}
      {!sends?.needsFile && (
        <Post action={SERVICES_SYNC} label={COPY.now[way]} service={service} />
      )}
    </>
  )
}

function Connected({
  view,
  way,
  wrong,
}: {
  view: ServiceView
  way: 'both' | 'write'
  wrong: FormError | undefined
}) {
  const { service, syncing, waitUntil, slow } = view
  const { stopped, undo, sends } = view
  const name = SERVICE_NAMES[service]
  // While it waits for her or undoes, there is nothing to sync.
  const still = stopped !== null || undo?.running === true
  return (
    <>
      <Progress view={view} way={way} still={still} />
      {sends?.needsFile && (
        <PlainNotice>{COPY.sends.needsFile(name)}</PlainNotice>
      )}
      {stopped && <Stopped service={service} stopped={stopped} />}
      <Ending view={view} way={way} wrong={wrong} />
      {!still && !syncing && waitUntil === null ? (
        <SyncNow view={view} way={way} />
      ) : (
        waitUntil !== null && (
          <PlainNotice>
            {(slow ? COPY.slow : COPY.wait)(name, at(waitUntil))}
          </PlainNotice>
        )
      )}
      {sends && sends.asks.length > 0 && !still && (
        <Asks service={service} asks={sends.asks} />
      )}
      {undo && <Undo service={service} undo={undo} waitUntil={waitUntil} />}
    </>
  )
}

/** Her word on one of those titles, or on all. */
function Answer({
  service,
  answer,
  label,
  of,
  one,
}: {
  service: ServiceId
  answer: 'criar' | 'deixar'
  label: string
  /** The ones she sees: another may have come since. */
  of: readonly AskedView[]
  one?: AskedView
}) {
  return (
    <form action={SERVICES_CREATE} method="post">
      <input type="hidden" name="servico" value={service} />
      <input type="hidden" name="resposta" value={answer} />
      <input
        type="hidden"
        name="titulos"
        value={of.map(({ id }) => id).join()}
      />
      <FormButton
        type="submit"
        variant={one ? 'link' : 'option'}
        aria-label={one && COPY.sends.label(label, COPY.sends.line(one))}
      >
        {label}
      </FormButton>
    </form>
  )
}

/** The titles that may already be on her list there. One answer does for all;
 * the list, which may be long, is folded with one for each. */
function Asks({
  service,
  asks,
}: {
  service: ServiceId
  asks: readonly AskedView[]
}) {
  const words = COPY.sends
  const name = SERVICE_NAMES[service]
  return (
    <div className="flex w-full flex-col gap-3">
      <h3 className="text-title-s">{words.title(asks.length)}</h3>
      <p>{words.lead(name)}</p>
      <div className="flex flex-wrap gap-2">
        <Answer
          service={service}
          answer="criar"
          label={words.createAll(asks.length)}
          of={asks}
        />
        <Answer
          service={service}
          answer="deixar"
          label={words.leave}
          of={asks}
        />
      </div>
      <p className="text-caption text-fg-2">{words.leftOut}</p>
      <FoldRow summary={words.list}>
        <ul className="flex flex-col divide-y divide-line">
          {asks.map((one) => (
            <li
              key={one.id}
              className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2"
            >
              <p className="min-w-0 font-semibold break-words">
                {words.line(one)}
              </p>
              <div className="flex flex-wrap gap-x-4">
                <a
                  href={`https://myanimelist.net/anime/${one.id}`}
                  target="_blank"
                  rel="noopener noreferrer"
                  aria-label={COPY.waiting.thereLabel(words.line(one), name)}
                  className={buttonClass({
                    variant: 'quiet',
                    className: '-mx-2',
                  })}
                >
                  {COPY.waiting.there(name)}
                </a>
                <Answer
                  service={service}
                  answer="criar"
                  label={words.create(name)}
                  of={[one]}
                  one={one}
                />
                <Answer
                  service={service}
                  answer="deixar"
                  label={words.leave}
                  of={[one]}
                  one={one}
                />
              </div>
            </li>
          ))}
        </ul>
      </FoldRow>
    </div>
  )
}

/** The deletion that stopped, with her two answers. The one that keeps goes
 * at once; the other asks first. */
function Stopped({
  service,
  stopped: { id, titles, of },
}: {
  service: ServiceId
  stopped: NonNullable<ServiceView['stopped']>
}) {
  const { stop } = COPY
  const name = SERVICE_NAMES[service]
  const answer = (answer: 'tirar' | 'devolver') => (
    <>
      <input type="hidden" name="servico" value={service} />
      <input type="hidden" name="parada" value={id} />
      <input type="hidden" name="resposta" value={answer} />
    </>
  )
  return (
    <div className="flex w-full flex-col gap-3">
      <Notice tone="alert" as="div">
        <p className="font-semibold">{stop.title}</p>
        <p>{stop.text(name, titles, of)}</p>
      </Notice>
      <div className="flex flex-wrap gap-2">
        <form action={SERVICES_ANSWER} method="post">
          {answer('devolver')}
          <FormButton type="submit">{stop.keep(name)}</FormButton>
        </form>
        <Asked
          button={stop.confirm}
          action={SERVICES_ANSWER}
          title={stop.ask.title(titles)}
          yes={stop.ask.yes}
          no={stop.ask.no}
          fields={answer('tirar')}
        >
          {stop.ask.text(name)}
        </Asked>
      </div>
    </div>
  )
}

/** What the Finder sent there, which she may take back for 30 days. */
function Undo({
  service,
  undo: { until, changes, checks, running, stayed },
  waitUntil,
}: {
  service: ServiceId
  undo: NonNullable<ServiceView['undo']>
  waitUntil: number | null
}) {
  const { undo } = COPY
  const name = SERVICE_NAMES[service]
  if (running)
    return (
      <PlainNotice>
        {waitUntil === null
          ? undo.running(name)
          : undo.waits(name, at(waitUntil))}
      </PlainNotice>
    )
  const left = stayed > 0 && (
    <PlainNotice>{undo.stayed(stayed, name)}</PlainNotice>
  )
  if (changes === 0) return left || null
  return (
    <div className="flex flex-col items-start gap-2">
      {left}
      <h3 className="text-title-s">{undo.title}</h3>
      <p>{undo.text(changes, name, at(until))}</p>
      <Asked
        button={undo.button}
        action={SERVICES_UNDO}
        title={undo.ask.title(name)}
        yes={undo.ask.yes}
        no={undo.ask.no}
        fields={<input type="hidden" name="servico" value={service} />}
      >
        {undo.ask.text(name)}{' '}
        {checks ? undo.ask.checked : undo.ask.unchecked(name)}
      </Asked>
    </div>
  )
}

/** A form that asks before it goes. */
function Asked({
  button,
  action,
  title,
  yes,
  no,
  fields,
  children,
}: {
  button: string
  action: string
  title: string
  yes: string
  no: string
  fields: ReactNode
  children: ReactNode
}) {
  const [open, setOpen] = useState(false)
  const heading = useId()
  const text = useId()
  return (
    <>
      <FormButton type="button" variant="option" onClick={() => setOpen(true)}>
        {button}
      </FormButton>
      <Modal
        open={open}
        onClose={() => setOpen(false)}
        look="confirm"
        labelledBy={heading}
        describedBy={text}
      >
        <form action={action} method="post" className="flex flex-col gap-3">
          {fields}
          <h2 id={heading} className="text-title-m">
            {title}
          </h2>
          <p id={text} className="text-fg-2">
            {children}
          </p>
          <div className="flex flex-wrap gap-2">
            <FormButton type="submit">{yes}</FormButton>
            <FormButton
              type="button"
              variant="option"
              onClick={() => setOpen(false)}
            >
              {no}
            </FormButton>
          </div>
        </form>
      </Modal>
    </>
  )
}

type ConsentProps = {
  service: ConnectableService
  way: 'both' | 'write'
  label: string
  wrong: FormError | undefined
}

/** The way to connect, closed: a row, or the button of a service whose first
 * step it is. */
function Consent({
  open,
  lead = false,
  ...form
}: ConsentProps & {
  open: boolean
  /** Closed, it is a button in place of a row (#5146). */
  lead?: boolean
}) {
  const [pressed, press] = useState(false)
  if (!lead)
    return (
      <FoldRow summary={form.label} open={open} className="w-full">
        <ConsentForm {...form} />
      </FoldRow>
    )
  if (open || pressed) return <ConsentForm {...form} focused={pressed} />
  return (
    <FormButton type="button" onClick={() => press(true)}>
      {form.label}
    </FormButton>
  )
}

/** What is read, kept and sent, and the yes to all of it, before the way to
 * the service. */
function ConsentForm({
  service,
  way,
  label,
  wrong,
  focused = false,
}: ConsentProps & {
  /** The button she pressed gave its place to this. */
  focused?: boolean
}) {
  const name = SERVICE_NAMES[service]
  const place = useRef<HTMLFormElement>(null)
  useEffect(() => {
    if (focused) place.current?.focus()
  }, [focused])
  const box = useRef<HTMLElement>(null)
  const missing = useId()
  const unticked = wrong === 'consentimento'
  const password = asksPassword(service)
  useEffect(() => {
    if (unticked) box.current?.focus()
  }, [unticked])
  return (
    <form
      ref={place}
      tabIndex={-1}
      action={connectPath(service)}
      method="post"
      aria-label={label}
      className="flex w-full flex-col items-start gap-3 outline-none"
    >
      {CONSENTS[service].does.map(({ title, items }) => (
        <div key={title} className="flex flex-col gap-1">
          <p className="font-semibold">{title}</p>
          <ul className="flex list-disc flex-col gap-1 pl-4">
            {items.map((item) => (
              <li key={item}>{item}</li>
            ))}
          </ul>
        </div>
      ))}
      {password && <Login name={name} wrong={unticked ? undefined : wrong} />}
      <label className="flex min-h-control w-full cursor-pointer items-center gap-2.5 rounded-md bg-sunken px-3 py-2">
        <Checkbox
          ref={box}
          name="consentir"
          value="sim"
          required
          aria-invalid={unticked || undefined}
          aria-describedby={unticked ? missing : undefined}
        />
        <span>{way === 'write' ? COPY.consentWrite : COPY.consent}</span>
      </label>
      {unticked && (
        <div id={missing}>
          <Alert>{COPY.errors.consentimento(name)}</Alert>
        </div>
      )}
      <FormButton type="submit">{label}</FormButton>
      <p className="text-caption text-fg-2">
        {password
          ? COPY.password.after
          : (way === 'write' ? COPY.afterWrite : COPY.after)(name)}
      </p>
    </form>
  )
}

/** Her name and password at a service that has no page to ask her. The page
 * never holds them: the browser sends them with the form, and the answer
 * brings neither back. */
function Login({
  name,
  wrong,
}: {
  name: string
  wrong: Exclude<FormError, 'consentimento'> | undefined
}) {
  const { password: words, errors } = COPY
  const id = useId()
  const first = useRef<HTMLInputElement>(null)
  useEffect(() => {
    if (wrong) first.current?.focus()
  }, [wrong])
  const field = {
    required: true,
    // It is no login of the Finder's: the browser should not keep it as one.
    autoComplete: 'off',
    autoCapitalize: 'none',
    spellCheck: false,
    maxLength: 500,
    'aria-invalid': wrong ? true : undefined,
    'aria-describedby': wrong ? `${id}-wrong` : `${id}-warning`,
  } as const
  return (
    <div className="flex w-full max-w-prose flex-col gap-3">
      <div id={`${id}-warning`}>
        <PlainNotice>{words.warning(name)}</PlainNotice>
      </div>
      {wrong && (
        <div id={`${id}-wrong`}>
          <Alert>{errors[wrong](name)}</Alert>
        </div>
      )}
      <div>
        <Label htmlFor={`${id}-name`}>{words.username(name)}</Label>
        <Input ref={first} id={`${id}-name`} name="usuario" {...field} />
      </div>
      <div>
        <Label htmlFor={`${id}-secret`}>{words.secret(name)}</Label>
        <Input id={`${id}-secret`} name="senha" type="password" {...field} />
      </div>
    </div>
  )
}

/** The file of her list there: the only way in from a service the Finder does
 * not read. One tap opens its export page in a new tab, by the link itself so
 * no browser blocks it, and leaves this one where the file goes (#5146). */
function FileWay({ view: { service, way, sends } }: { view: ServiceView }) {
  const name = SERVICE_NAMES[service]
  const router = useRouter()
  const step = sourcePath(`${MY_TASTE}/importar`, 'myanimelist')
  return (
    <>
      <p>{way === 'write' ? COPY.oneWay(name) : COPY.file.text(name)}</p>
      <div className="flex flex-wrap gap-x-4 gap-y-2">
        <a
          href={MAL_EXPORT}
          target="_blank"
          rel="noopener noreferrer"
          aria-label={COPY.file.linkLabel(name)}
          className={buttonClass({
            variant: sends?.needsFile ? 'primary' : 'secondary',
          })}
          onClick={() => router.history.push(step)}
        >
          {COPY.file.link}
          {/* Its grey is lost on the velvet. */}
          {!sends?.needsFile && <RowArrow />}
        </a>
        <AppLink href={step} className={buttonClass({ variant: 'quiet' })}>
          {COPY.file.have}
        </AppLink>
      </div>
      <p className="text-caption text-fg-2">{COPY.file.how(name)}</p>
    </>
  )
}

/** What found no place, folded: a list may be long. */
function Waiting({
  view: { service, way, waiting },
  open,
}: {
  view: ServiceView
  open: boolean
}) {
  const words = COPY.waiting
  return (
    <FoldRow
      summary={words.title(waiting.length)}
      open={open}
      className="w-full"
    >
      <p className="text-fg-2">
        {way === 'both' ? words.lead : words.leadFile}
      </p>
      <ul className="flex flex-col divide-y divide-line">
        {waiting.map((title) => (
          <WaitingRow key={title.key} service={service} waiting={title} />
        ))}
      </ul>
    </FoldRow>
  )
}

function WaitingRow({
  service,
  waiting,
}: {
  service: ServiceId
  waiting: WaitingView
}) {
  const words = COPY.waiting
  const { name, line, why } = waitingWords(service, waiting)
  const link = buttonClass({ variant: 'quiet', className: '-mx-2' })
  const site = SERVICE_NAMES[service]
  const { title, page, reason, kind } = waiting
  // A title the Catálogo lacks has no page here.
  const known = title !== null && reason !== 'not_in_catalog'
  return (
    <li className="flex flex-wrap items-center justify-between gap-x-4 gap-y-1 py-2">
      <div className="flex min-w-0 flex-col">
        <p className="font-semibold break-words">{line}</p>
        <p className="text-caption text-fg-2">{why}</p>
      </div>
      <div className="flex flex-wrap gap-x-4">
        {known ? (
          <AppLink
            href={titlePath(title, kind)}
            aria-label={words.openLabel(name)}
            className={link}
          >
            {words.open}
          </AppLink>
        ) : (
          waiting.name !== null && (
            <AppLink
              href={`/explorar?${new URLSearchParams({ q: waiting.name })}`}
              aria-label={words.findLabel(name)}
              className={link}
            >
              {words.find}
            </AppLink>
          )
        )}
        {page !== null && (
          <a
            href={page}
            target="_blank"
            rel="noopener noreferrer"
            aria-label={words.thereLabel(name, site)}
            className={link}
          >
            {words.there(site)}
          </a>
        )}
        <form action={SERVICES_DISMISS} method="post">
          <input type="hidden" name="servico" value={service} />
          <input type="hidden" name="titulo" value={waiting.key} />
          <FormButton
            type="submit"
            variant="link"
            aria-label={words.dismissLabel(name)}
          >
            {words.dismiss}
          </FormButton>
        </form>
      </div>
    </li>
  )
}

const ENTRY = {
  connected:
    'Sua conta está conectada. Veja a última sincronização e o que ficou sem lugar.',
  manage: 'Ver a conexão',
}

/** One service on the page of Importar. */
export function ServiceEntry({
  service,
  connected,
  endsAt = null,
}: {
  service: ServiceId
  connected: boolean
  /** When she has to connect again, if that is soon. */
  endsAt?: number | null | undefined
}) {
  return (
    <div className="flex flex-col gap-2.5">
      {endsAt !== null && (
        <Notice tone="alert">
          {COPY.endsSoon(SERVICE_NAMES[service], at(endsAt))}
        </Notice>
      )}
      <p className="text-body-m text-fg-2">
        {connected ? ENTRY.connected : COPY.offer(service)}
      </p>
      <AppLink
        href={servicePath(service)}
        className={buttonClass({
          variant: 'secondary',
          className: 'self-start',
        })}
      >
        {connected ? ENTRY.manage : COPY.connect(SERVICE_NAMES[service])}
        <RowArrow />
      </AppLink>
    </div>
  )
}

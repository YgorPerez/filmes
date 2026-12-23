import { useState, type ReactNode } from 'react'
import {
  DEBRID_STATUS,
  DEEPL_STATUS,
  DebridFields,
  HOUSEHOLDS,
  OPEN_SUBTITLES,
  SERVICE_SITES,
  statusLine,
  type DebridService,
  type ServiceStatuses,
} from '@filmes/finder/administration'
import {
  householdTechnicalPath,
  SERVICE_WORDS,
  TECHNICAL_SERVICES,
  type TechnicalService,
} from '@filmes/finder/household-page'
import {
  householdActionPath,
  type HouseholdRefusal,
} from '#/content/session-request'
import { householdActionSubmit } from '#/content/lists'
import type { HouseholdPage } from '#/platform/households'
import { shortDate } from './dates'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { FoldRow } from './ds/fold-row'
import { InlineIcon } from './ds/icons'
import { LinkRow } from './ds/link-list'
import { Alert } from './ds/notice'
import { PickField, RequiredField, SecretField } from './household-field'
import {
  ServiceStatusBadge,
  useServiceStatus,
} from './household-service-status'
import { Submit } from './person-parts'
import { ValidatedForm } from './post-form'
import { ServiceSiteLink } from './service-site-link'

// The services of a Casa's Ajustes técnicos (#3204, spec #3166, D31): a line
// each, with its state or what it is for. One that is off leads to its form
// alone; one that is on, to its page, with its state, its quota and the ways
// to change and remove it. A refused save stays in its form, with why.

const page = HOUSEHOLDS.page

type ServiceProps = {
  household: HouseholdPage
  /** Why the last form of the service was refused. */
  refusal: HouseholdRefusal | undefined
}

export const isService = (view: string): view is TechnicalService =>
  (TECHNICAL_SERVICES as readonly string[]).includes(view)

/** What is saved of a service, in a line; null while it is off. */
function savedLine(
  { debrid, deepl, openSubtitles }: HouseholdPage,
  service: TechnicalService,
) {
  if (service === 'debrid')
    return (
      debrid &&
      page.debridConfigured(
        page.debridServices[debrid.service],
        shortDate(debrid.configuredOn),
      )
    )
  if (service === 'deepl')
    return deepl && page.deeplConfigured(shortDate(deepl.configuredOn))
  return (
    openSubtitles &&
    OPEN_SUBTITLES.linked(
      openSubtitles.username,
      shortDate(openSubtitles.configuredOn),
    )
  )
}

/** How a service answers now, in a line; undefined before it does. */
function liveLine(statuses: ServiceStatuses, service: TechnicalService) {
  const { debrid, deepl, opensubtitles } = statuses
  if (service === 'debrid') return debrid && statusLine(debrid, DEBRID_STATUS)
  if (service === 'deepl') return deepl && statusLine(deepl, DEEPL_STATUS)
  return opensubtitles && statusLine(opensubtitles, OPEN_SUBTITLES)
}

/** The Real-Debrid key waits for its check before it plays. */
const isUnverified = ({ debrid }: HouseholdPage, service: TechnicalService) =>
  service === 'debrid' && debrid?.service === 'real-debrid' && !debrid.torrentio

/** A service by its name: the debrid, by the one in use. */
export const serviceTitle = (
  { debrid }: HouseholdPage,
  service: TechnicalService,
) =>
  service === 'debrid' && debrid
    ? page.debridServices[debrid.service]
    : SERVICE_WORDS[service].title

export function HouseholdServiceRows({
  household,
}: {
  household: HouseholdPage
}) {
  const on = TECHNICAL_SERVICES.some((one) => savedLine(household, one))
  const { data: statuses } = useServiceStatus(household.household, on)
  return (
    <section aria-labelledby="servicos-titulo" className="flex flex-col gap-2">
      <h2 id="servicos-titulo" className="text-title-m">
        Serviços
      </h2>
      <ul className="overflow-hidden rounded-md border border-line bg-raised">
        {TECHNICAL_SERVICES.map((service) => (
          <li
            key={service}
            id={service}
            className="not-first:border-t not-first:border-line"
          >
            <ServiceRow
              household={household}
              service={service}
              statuses={statuses ?? {}}
            />
          </li>
        ))}
      </ul>
    </section>
  )
}

function ServiceRow({
  household,
  service,
  statuses,
}: {
  household: HouseholdPage
  service: TechnicalService
  statuses: ServiceStatuses
}) {
  const href = householdTechnicalPath(household.household, service)
  const label = serviceTitle(household, service)
  const saved = savedLine(household, service)
  if (saved === null)
    return (
      <div className="flex min-h-14 items-center gap-3 py-2.5 pr-2 pl-4">
        <span className="min-w-0 flex-1">
          <span className="block text-title-s">{label}</span>
          <span className="mt-0.5 block text-caption text-fg-2">
            {SERVICE_WORDS[service].purpose}
          </span>
        </span>
        <AppLink
          href={href}
          aria-label={`Adicionar ${label}`}
          className={buttonClass({ variant: 'quiet' })}
        >
          <InlineIcon name="plus" className="size-[18px]" />
          Adicionar
        </AppLink>
      </div>
    )
  const refused = statuses[service]?.state === 'refused'
  const hint =
    isUnverified(household, service) && !refused
      ? 'Falta verificar a chave'
      : (liveLine(statuses, service) ?? saved)
  const aside = refused && <span className="text-error">Recusado</span>
  return <LinkRow item={{ href, label, hint, aside }} />
}

/** A form of the page, with its `acao`: `children` see whether it posts. */
export function HouseholdForm({
  values,
  slug,
  action,
  label,
  className,
  children,
}: {
  values?: Record<string, string | undefined>
  slug: string
  action: string
  label: string
  className?: string
  children: (busy: boolean) => ReactNode
}) {
  return (
    <ValidatedForm
      submit={householdActionSubmit}
      values={{ ...values, acao: action }}
      action={householdActionPath(slug)}
      label={label}
      className={className}
    >
      {(busy) => <>{children(busy)}</>}
    </ValidatedForm>
  )
}

/** A service's page: what it is for, its state, and its forms. */
export function HouseholdService({
  household,
  service,
  refusal,
}: ServiceProps & { service: TechnicalService }) {
  const Body = BODIES[service]
  return (
    <>
      <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">
        {SERVICE_WORDS[service].lead}
      </p>
      <Body household={household} refusal={refusal} />
    </>
  )
}

/** The rest of what a service is, behind one line. */
const More = ({ children }: { children: ReactNode }) => (
  <FoldRow summary="Saiba mais">
    <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">{children}</p>
  </FoldRow>
)

/** The form of a service, with why it was refused: the page's only thing
 * while the service is off, and behind `change` once it is on. A saved key
 * the service refuses opens it too. */
function ServiceForm({
  household,
  service,
  refusal,
  change,
  children,
}: ServiceProps & {
  service: TechnicalService
  /** "Trocar chave". */
  change: string
  children: ReactNode
}) {
  const on = savedLine(household, service) !== null
  const { data: statuses } = useServiceStatus(household.household, on)
  const form = (
    <>
      {refusal && <Alert>{HOUSEHOLDS.refusals[refusal]}</Alert>}
      {children}
    </>
  )
  if (!on) return form
  const refused = statuses?.[service]?.state === 'refused'
  return (
    <FoldRow summary={change} open={refusal !== undefined || refused}>
      {form}
    </FoldRow>
  )
}

const Saved = ({ children }: { children: ReactNode }) => (
  <p className="text-caption text-fg-2">{children}</p>
)

function HouseholdDebridFields({
  busy,
  initial,
}: {
  busy: boolean
  initial: DebridService
}) {
  const copy = HOUSEHOLDS.page
  // The link to the key page follows the service picked (#2131).
  const [service, setService] = useState(initial)
  return (
    <DebridFields
      select={(title, options) => (
        <PickField
          label={title}
          name="servico-debrid"
          defaultValue={initial}
          onChange={(event) =>
            setService(event.currentTarget.value as DebridService)
          }
          options={options.map(([value, label]) => ({ value, label }))}
        />
      )}
      secret={(title, limit, hint) => (
        <>
          <ServiceSiteLink site={SERVICE_SITES.debrid(service)} />
          <SecretField
            label={title}
            busy={busy}
            name="chave"
            maxLength={limit}
            placeholder={hint}
          />
        </>
      )}
      submit={(title) => (
        <Submit disabled={busy}>{busy ? copy.debridSaving : title}</Submit>
      )}
    />
  )
}

async function verifyDebrid(household: string, enabled: boolean) {
  const response = await fetch('/api/tv/verificar', {
    method: 'POST',
    headers: { 'content-type': 'application/json' },
    body: JSON.stringify({ household, enabled: enabled }),
  })
  if (!response.ok) throw new Error('Verification failed')
  const { status } = (await response.json()) as { status: string }
  const messages: Record<string, string> = {
    valid:
      'Chave válida. Conta Premium confirmada. Real-Debrid ativo nas fontes.',
    invalid_key: 'O Real-Debrid recusou a chave. Salve uma chave válida.',
    not_premium: 'A chave é válida, mas a conta não tem Premium ativo.',
    provider_denied: 'O Real-Debrid bloqueou o acesso desta rede ou conta.',
    disabled: enabled
      ? 'O servidor está usando um catálogo fixo.'
      : 'Real-Debrid desativado. A Casa recebe as fontes por torrent.',
  }
  return { status, messages }
}
/** What a verified key lets the Casa's devices do. */
const DebridNotice = () => (
  <p className="text-caption text-fg-2">
    Ao assistir ou baixar, os aparelhos desta Casa poderão adicionar arquivos à
    sua conta e consumir sua cota. Use apenas conteúdo autorizado. A chave não é
    enviada aos add-ons de torrent.
  </p>
)

// The Casa's debrid service and key (#1812): the key is write-only, so the
// page only says which service and since when.
function RealDebrid({
  household,
  enabled,
}: {
  household: string
  enabled: boolean
}) {
  const [activation, setActive] = useState<boolean>()
  const active = activation ?? enabled
  const [message, setMessage] = useState('')
  const [busy, setBusy] = useState(false)
  function verify(turnOn: boolean) {
    setBusy(true)
    return checkKey(turnOn).finally(() => setBusy(false))
  }
  async function checkKey(turnOn: boolean) {
    try {
      const { status, messages } = await verifyDebrid(household, turnOn)
      if (status === 'valid' || status === 'disabled')
        setActive(status === 'valid')
      setMessage(
        messages[status] ?? 'Não foi possível consultar o Real-Debrid agora.',
      )
    } catch {
      setMessage(
        'Não foi possível verificar a chave. Atualize a página e tente novamente.',
      )
    }
  }
  return (
    <div className="flex flex-col items-start gap-2">
      <p role="status">
        {busy
          ? 'Consultando o Real-Debrid…'
          : message ||
            (active
              ? 'Real-Debrid ativo para esta chave.'
              : 'Chave salva. Falta verificar e ativar a reprodução.')}
      </p>
      <Button
        variant="secondary"
        disabled={busy}
        onClick={() => void verify(true)}
      >
        {active ? 'Verificar chave' : 'Verificar chave e ativar o Real-Debrid'}
      </Button>
      {active && (
        <Button
          variant="quiet"
          disabled={busy}
          onClick={() => void verify(false)}
        >
          Desativar o Real-Debrid
        </Button>
      )}
    </div>
  )
}

function DebridServiceBody({ household, refusal }: ServiceProps) {
  const { household: slug, debrid } = household
  return (
    <>
      {debrid !== null && (
        <div className="flex flex-col gap-1">
          <ServiceStatusBadge
            household={slug}
            service="debrid"
            copy={DEBRID_STATUS}
          />
          <Saved>{savedLine(household, 'debrid')}</Saved>
        </div>
      )}
      {debrid?.service === 'real-debrid' && (
        <RealDebrid
          key={slug + debrid.configuredOn + String(debrid.torrentio)}
          household={slug}
          enabled={!!debrid.torrentio}
        />
      )}
      <DebridNotice />
      <ServiceForm
        household={household}
        service="debrid"
        refusal={refusal}
        change="Trocar serviço ou chave"
      >
        <HouseholdForm
          slug={slug}
          action="debrid"
          label={page.debrid}
          className="flex flex-col gap-2.5"
          values={{ 'servico-debrid': debrid?.service ?? 'real-debrid' }}
        >
          {(busy) => (
            <HouseholdDebridFields
              busy={busy}
              initial={debrid?.service ?? 'real-debrid'}
            />
          )}
        </HouseholdForm>
      </ServiceForm>
      <More>{page.debridLead}</More>
      {debrid !== null && (
        <RemoveForm
          slug={slug}
          action="debrid-remover"
          label={page.debridRemove}
          pending={page.debridRemoving}
        />
      )}
    </>
  )
}

function RemoveForm({
  slug,
  action,
  label,
  pending,
}: {
  slug: string
  action: string
  label: string
  pending: string
}) {
  return (
    <HouseholdForm slug={slug} action={action} label={label}>
      {(busy) => (
        <Button type="submit" variant="danger" disabled={busy}>
          {busy ? pending : label}
        </Button>
      )}
    </HouseholdForm>
  )
}

// The Casa's DeepL key (#1944): a write-only field, like the debrid key. With
// it, a film with no subtitle in the profile's language gets a translated
// one. Once DeepL answers, its page says how much of the month it used
// (#2133).

function DeeplService({ household, refusal }: ServiceProps) {
  const { household: slug, deepl } = household
  return (
    <>
      {deepl !== null && (
        <div className="flex flex-col gap-1">
          <ServiceStatusBadge
            household={slug}
            service="deepl"
            copy={DEEPL_STATUS}
          />
          <Saved>{savedLine(household, 'deepl')}</Saved>
        </div>
      )}
      <ServiceForm
        household={household}
        service="deepl"
        refusal={refusal}
        change="Trocar chave"
      >
        <div className="flex flex-col">
          <ServiceSiteLink site={SERVICE_SITES.deepl.signUp} />
          <ServiceSiteLink site={SERVICE_SITES.deepl.key} />
        </div>
        <HouseholdForm
          slug={slug}
          action="deepl"
          label={page.deeplSave}
          className="flex flex-col gap-2.5"
        >
          {(busy) => (
            <>
              <SecretField
                label={page.deeplKey}
                busy={busy}
                name="chave"
                maxLength={200}
                placeholder={page.debridKeyHint}
              />
              <Submit disabled={busy}>
                {busy ? page.debridSaving : page.deeplSave}
              </Submit>
            </>
          )}
        </HouseholdForm>
      </ServiceForm>
      <More>{page.deeplLead}</More>
      {deepl !== null && (
        <RemoveForm
          slug={slug}
          action="deepl-remover"
          label={page.deeplRemove}
          pending={page.debridRemoving}
        />
      )}
    </>
  )
}

// The Casa's OpenSubtitles.com account (#1956): a Dono links it, and the
// subtitles the Casa downloads from OpenSubtitles.com count against its
// quota; without it, they come from the other sources (#2653). The password
// is write-only: the page only says which account and since when.

function LoginFields({ busy }: { busy: boolean }) {
  const copy = OPEN_SUBTITLES
  return (
    <>
      <RequiredField
        label={copy.username}
        name="usuario"
        maxLength={256}
        autoComplete="off"
      />
      <SecretField
        label={copy.password}
        busy={busy}
        name="senha"
        maxLength={256}
        placeholder={copy.passwordHint}
      />
      <Submit disabled={busy}>{busy ? copy.linking : copy.link}</Submit>
    </>
  )
}

function OpenSubtitlesService({ household, refusal }: ServiceProps) {
  const { household: slug, openSubtitles } = household
  const copy = OPEN_SUBTITLES
  return (
    <>
      {openSubtitles !== null && (
        <div className="flex flex-col gap-1">
          <ServiceStatusBadge
            household={slug}
            service="opensubtitles"
            copy={copy}
          />
          <Saved>{savedLine(household, 'opensubtitles')}</Saved>
        </div>
      )}
      <ServiceForm
        household={household}
        service="opensubtitles"
        refusal={refusal}
        change="Trocar conta"
      >
        <ServiceSiteLink site={SERVICE_SITES.openSubtitles} />
        <HouseholdForm
          slug={slug}
          action="opensubtitles"
          label={copy.link}
          className="flex flex-col gap-2.5"
        >
          {(busy) => <LoginFields busy={busy} />}
        </HouseholdForm>
      </ServiceForm>
      <More>{copy.lead}</More>
      {openSubtitles !== null && (
        <RemoveForm
          slug={slug}
          action="opensubtitles-remover"
          label={copy.unlink}
          pending={copy.unlinking}
        />
      )}
    </>
  )
}

const BODIES: Record<TechnicalService, (props: ServiceProps) => ReactNode> = {
  debrid: DebridServiceBody,
  deepl: DeeplService,
  opensubtitles: OpenSubtitlesService,
}

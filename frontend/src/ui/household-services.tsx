import { useState, type ReactNode } from 'react'
import {
  DEBRID_STATUS,
  DEEPL_STATUS,
  DebridFields,
  HOUSEHOLDS,
  OPEN_SUBTITLES,
  providerLines,
  SERVICE_SITES,
  type DebridKey,
  type DebridService,
  type ServiceStatuses,
} from '@filmes/finder/administration'
import { debridToFill, movedDebrid } from '@filmes/finder/debrid-order'
import {
  debridSaved,
  debridWaiting,
  householdTechnicalPath,
  platformKeyLines,
  SERVICE_WORDS,
  TECHNICAL_SERVICES,
  type TechnicalService,
} from '@filmes/finder/household-page'
import type { HouseholdRefusal } from '#/content/session-request'
import { shortDate } from './dates'
import { AppLink, Button } from './ds/button'
import { buttonClass } from './ds/button-class'
import { FoldRow } from './ds/fold-row'
import { InlineIcon } from './ds/icons'
import { LinkRow } from './ds/link-list'
import { Alert, Notice } from './ds/notice'
import { HouseholdForm } from './household-forms'
import { PickField, RequiredField, SecretField } from './household-field'
import {
  ServiceStatusBadge,
  useServiceStatus,
} from './household-service-status'
import {
  liveLine,
  refusedDebrid,
  refusedLine,
  savedLine,
  serviceTitle,
  type HouseholdPage,
} from './household-view'
import { Submit } from './person-parts'
import { ServiceSiteLink } from './service-site-link'

// The services of a Casa's Ajustes técnicos (#3204, spec #3166, D31): a line
// each, with its state or what it is for. One that is off leads to its form
// alone; one that is on, to its page, with its state, its quota and the ways
// to change and remove it. A refused save stays in its form, with why.

const page = HOUSEHOLDS.page
const DEBRID_SERVICES = Object.keys(page.debridServices) as DebridService[]

type ServiceProps = {
  household: HouseholdPage
  /** Why the last form of the service was refused. */
  refusal: HouseholdRefusal | undefined
}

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
            {(service === 'debrid' &&
              platformKeyLines(household.platformKey, []).may) ||
              SERVICE_WORDS[service].purpose}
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
  const refused = refusedLine(statuses, service)
  const waiting =
    service === 'debrid' ? debridWaiting(household.debrid) : undefined
  const hint = refused ?? waiting ?? liveLine(statuses, service) ?? saved
  const aside = refused && <span className="text-error">Recusado</span>
  return <LinkRow item={{ href, label, hint, aside }} />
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
  const refused = !!statuses && !!refusedLine(statuses, service)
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

/** What a key lets the Casa's devices do. */
const DebridNotice = () => (
  <p className="text-caption text-fg-2">
    Ao assistir ou baixar, os aparelhos desta Casa poderão adicionar arquivos às
    suas contas e consumir sua cota. Use apenas conteúdo autorizado. Nenhuma
    chave é enviada aos add-ons de torrent.
  </p>
)

// The Casa's debrid keys (#1812, #3447): one per service, each write-only, so
// the page only says which services, since when and how each answers. A saved
// key plays at once.

/** Moves a key one place in the Casa's order. */
function MoveKey({
  household: { household: slug, debrid },
  service,
  word,
  way,
}: {
  household: HouseholdPage
  service: DebridService
  word: string
  way: 'up' | 'down'
}) {
  const label = `${word} ${page.debridServices[service]}`
  const services = debrid.map((one) => one.service)
  return (
    <HouseholdForm
      slug={slug}
      action="debrid-ordem"
      label={label}
      values={{ 'servico-debrid': movedDebrid(services, service, way) }}
    >
      {(busy) => (
        <Button
          type="submit"
          variant="quiet"
          disabled={busy}
          aria-label={label}
        >
          {word}
        </Button>
      )}
    </HouseholdForm>
  )
}

function DebridKeyItem({
  household,
  saved,
  index,
}: {
  household: HouseholdPage
  saved: DebridKey
  index: number
}) {
  const { household: slug, debrid } = household
  const { service, plays } = saved
  const name = page.debridServices[service]
  const key = { household, service }
  return (
    <li
      aria-label={name}
      className="flex flex-col gap-1 px-4 py-3 not-first:border-t not-first:border-line"
    >
      <h3 className="text-title-s">{name}</h3>
      {!plays && (
        <p className="text-caption text-fg">{page.debridWaiting([name])}</p>
      )}
      <ServiceStatusBadge
        household={slug}
        pick={({ debrid: read }) =>
          read?.find((one) => one.service === service)?.status
        }
        copy={DEBRID_STATUS}
      />
      <Saved>{debridSaved(saved)}</Saved>
      <div className="flex flex-wrap gap-2">
        {index > 0 && <MoveKey {...key} word={page.debridUp} way="up" />}
        {index < debrid.length - 1 && (
          <MoveKey {...key} word={page.debridDown} way="down" />
        )}
        <RemoveForm
          slug={slug}
          action="debrid-remover"
          label={page.debridRemove}
          of={name}
          pending={page.debridRemoving}
          values={{ 'servico-debrid': service }}
        />
      </div>
    </li>
  )
}

/** Asks an admin for the Chave do Finder (#4022), and once asked, since
 * when. */
function KeyRequest({
  slug,
  request: { requestedOn },
}: {
  slug: string
  request: NonNullable<HouseholdPage['keyRequest']>
}) {
  if (requestedOn !== null)
    return <Notice>{page.keyRequested(shortDate(requestedOn))}</Notice>
  return (
    <div className="flex flex-col items-start gap-2.5">
      <p className="max-w-[60ch] text-body-m text-pretty">
        {page.keyRequestLead}
      </p>
      <HouseholdForm slug={slug} action="debrid-pedir" label={page.keyRequest}>
        {(busy) => (
          <Submit disabled={busy}>
            {busy ? page.keyRequesting : page.keyRequest}
          </Submit>
        )}
      </HouseholdForm>
    </div>
  )
}

function DebridServiceBody({ household, refusal }: ServiceProps) {
  const { household: slug, debrid, platformKey, keyRequest } = household
  const { data: statuses } = useServiceStatus(slug, debrid.length > 0)
  const lent = platformKeyLines(platformKey, debrid, statuses?.debrid)
  // The key to paste again, or a service the Casa does not have yet.
  const initial = debridToFill(
    DEBRID_SERVICES,
    debrid.map((saved) => saved.service),
    refusedDebrid(statuses ?? {}),
  )
  return (
    <>
      {lent.covers && <Notice tone="alert">{lent.covers}</Notice>}
      {lent.may && <Notice>{lent.may}</Notice>}
      {keyRequest && <KeyRequest slug={slug} request={keyRequest} />}
      {debrid.length > 0 && (
        <section
          aria-labelledby="chaves-titulo"
          className="flex flex-col gap-2"
        >
          <h2 id="chaves-titulo" className="text-title-m">
            {page.debridKeys}
          </h2>
          {debrid.length > 1 && <Saved>{page.debridOrder}</Saved>}
          <ol className="overflow-hidden rounded-md border border-line bg-raised">
            {debrid.map((one, index) => (
              <DebridKeyItem
                key={one.service}
                household={household}
                saved={one}
                index={index}
              />
            ))}
          </ol>
        </section>
      )}
      <DebridNotice />
      <ServiceForm
        household={household}
        service="debrid"
        refusal={refusal}
        change={page.debridChange}
      >
        <HouseholdForm
          key={initial}
          slug={slug}
          action="debrid"
          label={page.debrid}
          className="flex flex-col gap-2.5"
        >
          {(busy) => <HouseholdDebridFields busy={busy} initial={initial} />}
        </HouseholdForm>
        {debrid.length > 0 && <Saved>{page.debridChangeLead}</Saved>}
      </ServiceForm>
      <More>{page.debridLead}</More>
    </>
  )
}

function RemoveForm({
  slug,
  action,
  label,
  of,
  pending,
  values,
}: {
  slug: string
  action: string
  label: string
  /** Which one, for a screen reader, when the page has several. */
  of?: string
  pending: string
  values?: Record<string, string>
}) {
  const name = of ? `${label} do ${of}` : label
  return (
    <HouseholdForm slug={slug} action={action} label={name} values={values}>
      {(busy) => (
        <Button
          type="submit"
          variant="danger"
          disabled={busy}
          aria-label={of && name}
        >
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
            pick={(statuses) => statuses.deepl}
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
  const { data } = useServiceStatus(slug)
  const copy = OPEN_SUBTITLES
  return (
    <>
      <div className="flex flex-col gap-1">
        {providerLines(data?.subtitleProviders).map((line) => (
          <Saved key={line}>{line}</Saved>
        ))}
      </div>
      {openSubtitles !== null && (
        <div className="flex flex-col gap-1">
          <ServiceStatusBadge
            household={slug}
            pick={(statuses) => statuses.opensubtitles}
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

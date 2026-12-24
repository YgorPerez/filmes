import { lazy, Suspense, useEffect, useState, type ReactNode } from 'react'
import { useLocation } from '@tanstack/react-router'
import { ApprovalForm } from '@filmes/finder/approval'
import {
  DEBRID_STATUS,
  DEEPL_STATUS,
  DebridFields,
  DeviceList,
  HOUSEHOLDS,
  OPEN_SUBTITLES,
  SERVICE_SITES,
  type DebridService,
} from '@filmes/finder/administration'
import {
  HOUSEHOLD_PAGE,
  managersLine,
  technicalRows,
  type TechnicalPart,
} from '@filmes/finder/household-page'
import { householdActionPath } from '#/content/session-request'
import { householdActionSubmit, tvSubmit } from '#/content/lists'
import type { HouseholdPage } from '#/platform/households'
import type { ApprovalRequest } from './approval-request'
import { shortDate } from './dates'
import { AppLink, Button } from './ds/button'
import { buttonClass, FIELD } from './ds/button-class'
import { FoldSection } from './ds/fold-section'
import { Alert } from './ds/notice'
import { HouseholdAccessForm } from './household-access'
import { PickField, RequiredField, SecretField } from './household-field'
import {
  ServiceStatusBadge,
  useServiceStatus,
} from './household-service-status'
import { Submit } from './person-parts'
import { ValidatedForm } from './post-form'
import { ServiceSiteLink } from './service-site-link'

// A Casa's Ajustes técnicos (#2988, map #2937, D35), a view of its page
// (`?ajustes=tecnicos`): the Acesso compartilhado, the devices, the debrid
// key and the two subtitle services. Each is set once and folded (#2836),
// under a line that says whether it is on. The Casa's first page says
// nothing of them but the way here.

const page = HOUSEHOLDS.page

type TechnicalProps = {
  household: HouseholdPage
  self: string
  /** What the page's last form heard back. */
  answered: string | undefined
  /** What the QR of a device asks to approve (#3039). */
  approval?: ApprovalRequest
}

/** What a form of the devices hears back: none says `tvs`. */
const DEVICE_ANSWERS = ['tv', 'celular', 'administracao', 'desconectada']

const isAnswerOf = (id: TechnicalPart, answered: string | undefined) =>
  id === 'tvs'
    ? DEVICE_ANSWERS.includes(answered ?? '')
    : answered?.includes(id) === true

/** Ajustes técnicos: who may change them, then each part, folded. */
export function HouseholdTechnical(props: TechnicalProps) {
  const { household, self, answered } = props
  return (
    <>
      <p className="text-body-m text-fg-2">
        {managersLine(household.members, self)}
      </p>
      <div className="flex flex-col gap-group">
        <SharedAccess {...props} />
        <HouseholdTvs {...props} />
        <HouseholdDebridSection
          household={household.household}
          debrid={household.debrid}
          answered={answered}
        />
        <SubtitleServices household={household} answered={answered} />
      </div>
    </>
  )
}

/** The Acesso compartilhado, with whether it is on (#2135). */
function SharedAccess({ household, answered }: TechnicalProps) {
  const { access } = household
  return (
    <QuietSection
      id="acesso"
      title={HOUSEHOLD_PAGE.access}
      summary={
        access.opened ? page.access(access.status) : HOUSEHOLD_PAGE.unread
      }
      answered={answered}
    >
      <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">
        Para escolher um perfil e ver as Prateleiras, use um identificador de 4
        a 48 letras sem acentos, números ou hífens e uma senha de pelo menos 4
        caracteres. Salvar encerra os acessos compartilhados anteriores.
      </p>
      <HouseholdAccessForm household={household.household} />
    </QuietSection>
  )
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

/** A part of the page she sets once and seldom opens again (#2836), folded
 * under its title and a line of what it holds. A link to it opens it, and
 * so do the answer of its own form and a service that refuses what is saved
 * in it. */
function QuietSection({
  id,
  answered,
  asked = false,
  refused = false,
  children,
  ...head
}: {
  id: TechnicalPart
  title: string
  summary?: string
  /** What the page's last form heard back. */
  answered: string | undefined
  /** What the page was opened for is in it. */
  asked?: boolean
  /** The service refused the saved key or login: known only once the live
   * status answers, after the page. */
  refused?: boolean
  children: ReactNode
}) {
  const [open] = useState(() => asked || isAnswerOf(id, answered))
  const hash = useLocation({ select: (location) => location.hash })
  const linked = hash === id
  useEffect(() => {
    if (!linked) return
    const target = document.getElementById(hash)
    const fold = document.getElementById(id)?.querySelector('details')
    if (!target || !fold || fold.open) return
    fold.open = true
    target.scrollIntoView()
  }, [linked, hash, id])
  useEffect(() => {
    const fold = document.getElementById(id)?.querySelector('details')
    if (refused && fold) fold.open = true
  }, [refused, id])
  return (
    <FoldSection id={id} open={open} {...head}>
      {children}
    </FoldSection>
  )
}

const approvalButton = (title: string) => (
  <Button type="submit" variant="secondary">
    {title}
  </Button>
)

/** Whose approvals the page gives: a member without a Conta of a Dono's,
 * whose keeper confirms only the PIN. */
const kept = (household: HouseholdPage, self: string) =>
  household.members.filter((member) => !member.owner && member.person !== self)

/** Why the approval a QR asked for has no form here (#3039). */
function approvalProblem(
  household: HouseholdPage,
  self: string,
  { device, person }: ApprovalRequest,
) {
  if (!household.tvs) return undefined
  if (!household.tvs.some(({ id }) => id === device))
    return 'O aparelho deste QR não está nesta Casa. Peça outro QR no aparelho.'
  return person === undefined ||
    person === self ||
    kept(household, self).some((member) => member.person === person)
    ? undefined
    : `Este QR pede a Conta de @${person}. Entre com ela para autorizar.`
}

function deviceApprovals(
  household: HouseholdPage,
  self: string,
  id: string,
  asked?: ApprovalRequest,
) {
  const mine = asked?.device === id ? asked : undefined
  const codeOf = (person?: string) =>
    mine?.person === person ? mine?.code : undefined
  const approval = {
    slug: household.household,
    holder: self,
    field: FIELD,
    submit: approvalButton,
  }
  return (
    <>
      <ApprovalForm {...approval} id={id} code={codeOf()} />
      <ApprovalForm {...approval} id={id} personal={self} code={codeOf(self)} />
      {kept(household, self).map((member) => (
        <ApprovalForm
          key={member.person}
          {...approval}
          id={id}
          personal={member.person}
          code={codeOf(member.person)}
          keeper
        />
      ))}
    </>
  )
}

const TvRemote = lazy(() => import('./tv-remote'))

/** Controlar TV (#3040): the remote of any TV of the Casa with Finder open,
 * from this browser. */
function HouseholdRemote({
  household,
  self,
}: {
  household: string
  self: string
}) {
  const [open, setOpen] = useState<boolean>()
  const close = () => setOpen(false)
  if (open)
    return (
      <Suspense fallback={<p role="status">Abrindo o controle…</p>}>
        <TvRemote household={household} person={self} close={close} />
      </Suspense>
    )
  return (
    <Button
      variant="secondary"
      className="self-start"
      // Fechar was under the focus: the button takes it.
      ref={(button) => {
        if (open === false) button?.focus()
      }}
      onClick={() => setOpen(true)}
    >
      Controlar TV
    </Button>
  )
}

/** A device: disconnecting it, and what it asks. */
function Device({
  household,
  self,
  approval,
  device: { id, pairedOn, target, name },
  suffix,
}: Pick<TechnicalProps, 'household' | 'self' | 'approval'> & {
  device: NonNullable<HouseholdPage['tvs']>[number]
  suffix: string
}) {
  return (
    <div className="flex flex-col gap-2">
      <ValidatedForm
        action="/tv"
        submit={tvSubmit}
        values={{ casa: household.household, tv: id }}
        className="flex flex-wrap items-center justify-between gap-2.5"
      >
        {(busy) => (
          <>
            <p>
              {name ?? (target ? 'TV' : 'Aparelho')} · {suffix} · conectado em{' '}
              {shortDate(pairedOn)}
            </p>
            <Button type="submit" variant="secondary" disabled={busy}>
              {target ? 'Desconectar TV' : 'Desconectar aparelho'}
            </Button>
          </>
        )}
      </ValidatedForm>
      {deviceApprovals(household, self, id, approval)}
    </div>
  )
}

/** The remote of its TVs, the Casa's devices, what each one asks to do for a Dono, and the way to
 * connect one more. */
function HouseholdTvs({ household, self, answered, approval }: TechnicalProps) {
  const problem = approval && approvalProblem(household, self, approval)
  return (
    <QuietSection
      id="tvs"
      title={HOUSEHOLD_PAGE.devices}
      summary={
        technicalRows(household.technical).find(({ id }) => id === 'tvs')
          ?.detail
      }
      answered={answered}
      asked={approval !== undefined}
    >
      {problem && <Alert>{problem}</Alert>}
      {household.tvs?.length !== 0 && (
        <HouseholdRemote household={household.household} self={self} />
      )}
      {household.tvs === null ? (
        <Alert>Não foi possível consultar os aparelhos desta Casa.</Alert>
      ) : (
        <DeviceList
          devices={household.tvs}
          row={({ id, pairedOn, target, name }, suffix) => (
            <Device
              key={id}
              household={household}
              self={self}
              approval={approval}
              device={{ id, pairedOn, target, name }}
              suffix={suffix}
            />
          )}
        />
      )}
      <AppLink
        href="/tv"
        className={buttonClass({
          variant: 'quiet',
          className: 'self-start px-0',
        })}
      >
        Conectar uma TV
      </AppLink>
    </QuietSection>
  )
}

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
      <DebridNotice />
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

/** How the saved key answers, and the forms that save and remove it. */
function DebridBody({
  household,
  debrid,
}: Pick<HouseholdPage, 'debrid'> & { household: string }) {
  const copy = HOUSEHOLDS.page
  return (
    <div className="flex flex-col gap-2.5">
      {debrid !== null && (
        <ServiceStatusBadge
          household={household}
          service="debrid"
          copy={DEBRID_STATUS}
        />
      )}
      {debrid?.service === 'real-debrid' && (
        <RealDebrid
          key={household + debrid.configuredOn + String(debrid.torrentio)}
          household={household}
          enabled={!!debrid.torrentio}
        />
      )}
      <HouseholdForm
        slug={household}
        action="debrid"
        label={copy.debrid}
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
      {debrid !== null && (
        <HouseholdForm
          slug={household}
          action="debrid-remover"
          label={copy.debridRemove}
        >
          {(busy) => (
            <Submit disabled={busy}>
              {busy ? copy.debridRemoving : copy.debridRemove}
            </Submit>
          )}
        </HouseholdForm>
      )}
    </div>
  )
}

function HouseholdDebridSection({
  household,
  debrid,
  answered,
}: {
  household: string
  debrid: HouseholdPage['debrid']
  answered: string | undefined
}) {
  const copy = HOUSEHOLDS.page
  const { data: status } = useServiceStatus(household, debrid !== null)
  return (
    <QuietSection
      id="debrid"
      title={copy.debrid}
      summary={
        debrid === null
          ? 'Sem serviço de debrid'
          : copy.debridConfigured(
              copy.debridServices[debrid.service],
              shortDate(debrid.configuredOn),
            )
      }
      answered={answered}
      refused={status?.debrid?.state === 'refused'}
    >
      <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">
        {copy.debridLead}
      </p>
      <DebridBody household={household} debrid={debrid} />
    </QuietSection>
  )
}

/** The two sources of subtitles a Casa may set up, folded. */
function SubtitleServices({
  household: { household, deepl, openSubtitles },
  answered,
}: {
  household: HouseholdPage
  answered: string | undefined
}) {
  const { data: status } = useServiceStatus(
    household,
    deepl !== null || openSubtitles !== null,
  )
  return (
    <>
      <QuietSection
        id="deepl"
        title={page.deepl}
        summary={
          deepl === null
            ? 'Sem chave do DeepL'
            : page.deeplConfigured(shortDate(deepl.configuredOn))
        }
        answered={answered}
        refused={status?.deepl?.state === 'refused'}
      >
        <HouseholdDeeplSection household={household} deepl={deepl} />
      </QuietSection>
      <QuietSection
        id="opensubtitles"
        title={OPEN_SUBTITLES.title}
        summary={
          openSubtitles === null
            ? 'Sem conta ligada'
            : OPEN_SUBTITLES.linked(
                openSubtitles.username,
                shortDate(openSubtitles.configuredOn),
              )
        }
        answered={answered}
        refused={status?.opensubtitles?.state === 'refused'}
      >
        <HouseholdOpenSubtitlesSection
          household={household}
          account={openSubtitles}
        />
      </QuietSection>
    </>
  )
}

function DeeplKeyForm({ household }: { household: string }) {
  const copy = HOUSEHOLDS.page
  return (
    <HouseholdForm
      slug={household}
      action="deepl"
      label={copy.deeplSave}
      className="flex flex-col gap-2.5"
    >
      {(busy) => (
        <>
          <SecretField
            label={copy.deeplKey}
            busy={busy}
            name="chave"
            maxLength={200}
            placeholder={copy.debridKeyHint}
          />
          <Submit disabled={busy}>
            {busy ? copy.debridSaving : copy.deeplSave}
          </Submit>
        </>
      )}
    </HouseholdForm>
  )
}

// The Casa's DeepL key (#1944): a write-only field, like the debrid key. With
// it, a film with no subtitle in the profile's language gets a translated
// one. The fold around it says since when the key is saved (#2836), and once
// DeepL answers, this says how much of the month it used (#2133).

function HouseholdDeeplSection({
  household,
  deepl,
}: {
  household: string
  deepl: HouseholdPage['deepl']
}) {
  const copy = HOUSEHOLDS.page
  return (
    <>
      <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">
        {copy.deeplLead}
      </p>
      <div className="flex flex-col">
        <ServiceSiteLink site={SERVICE_SITES.deepl.signUp} />
        <ServiceSiteLink site={SERVICE_SITES.deepl.key} />
      </div>
      {deepl !== null && (
        <ServiceStatusBadge
          household={household}
          service="deepl"
          copy={DEEPL_STATUS}
        />
      )}
      <DeeplKeyForm household={household} />
      {deepl !== null && (
        <HouseholdForm
          slug={household}
          action="deepl-remover"
          label={copy.deeplRemove}
        >
          {(busy) => (
            <Submit disabled={busy}>
              {busy ? copy.debridRemoving : copy.deeplRemove}
            </Submit>
          )}
        </HouseholdForm>
      )}
    </>
  )
}

// The Casa's OpenSubtitles.com account (#1956): a Dono links it, and the
// subtitles the Casa downloads from OpenSubtitles.com count against its
// quota; without it, they come from the other sources (#2653). The password is write-only: the
// fold around this only says which account and since when (#2836).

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

function HouseholdOpenSubtitlesSection({
  household,
  account,
}: {
  household: string
  account: HouseholdPage['openSubtitles']
}) {
  const copy = OPEN_SUBTITLES
  return (
    <>
      <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">
        {copy.lead}
      </p>
      <ServiceSiteLink site={SERVICE_SITES.openSubtitles} />
      {account !== null && (
        <ServiceStatusBadge
          household={household}
          service="opensubtitles"
          copy={copy}
        />
      )}
      <HouseholdForm
        slug={household}
        action="opensubtitles"
        label={copy.link}
        className="flex flex-col gap-2.5"
      >
        {(busy) => <LoginFields busy={busy} />}
      </HouseholdForm>
      {account !== null && (
        <HouseholdForm
          slug={household}
          action="opensubtitles-remover"
          label={copy.unlink}
        >
          {(busy) => (
            <Submit disabled={busy}>
              {busy ? copy.unlinking : copy.unlink}
            </Submit>
          )}
        </HouseholdForm>
      )}
    </>
  )
}

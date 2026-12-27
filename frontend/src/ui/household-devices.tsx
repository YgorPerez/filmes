import { lazy, Suspense, useState } from 'react'
import { ApprovalForm } from '@filmes/finder/approval'
import {
  DEVICE_WORDS as WORDS,
  HOUSEHOLD_PAGE,
  householdTechnicalPath,
  lastUse,
  namedDevices,
} from '@filmes/finder/household-page'
import { TV_GUIDE, tvGuidePath } from '@filmes/finder/tv-guide'
import type { ApprovalRequest } from './approval-request'
import { shortDate } from './dates'
import { AppLink, Button } from './ds/button'
import { buttonClass, FIELD } from './ds/button-class'
import { cx } from './ds/cx'
import { FoldRow } from './ds/fold-row'
import { InlineIcon } from './ds/icons'
import { LinkList } from './ds/link-list'
import { Alert } from './ds/notice'
import { DeviceForm } from './household-forms'
import {
  deviceOf,
  DEVICE_VIEW,
  kept,
  type Device,
  type HouseholdPage,
} from './household-view'

// The Aparelhos of a Casa's Ajustes técnicos (#3204, spec #3166, D31): each
// device once, with its name and last use, and a page of its own for
// disconnecting it and for the approvals by code. Limpar lists the ones not
// used for 30 days before it disconnects any.

/** The list, with the way to connect one more. */
export function HouseholdDevices({
  household,
  self,
}: {
  household: HouseholdPage
  self: string
}) {
  const slug = household.household
  const devices = namedDevices(household.tvs ?? [])
  const unused = devices.filter((device) => device.unused)
  return (
    <section
      id="tvs"
      aria-labelledby="tvs-titulo"
      className="flex scroll-mt-4 flex-col gap-2"
    >
      <div className="flex items-center justify-between gap-2.5">
        <h2 id="tvs-titulo" className="text-title-m">
          {HOUSEHOLD_PAGE.devices}
        </h2>
        <AppLink href="/tv" className={buttonClass({ variant: 'quiet' })}>
          <InlineIcon name="plus" className="size-[18px]" />
          {WORDS.connect}
        </AppLink>
      </div>
      {household.tvs?.length !== 0 && (
        <HouseholdRemote household={slug} self={self} />
      )}
      {household.tvs === null && (
        <Alert>Não foi possível consultar os aparelhos desta Casa.</Alert>
      )}
      {household.tvs?.length === 0 && (
        <>
          <p className="text-body-m text-fg-2">Nenhum aparelho conectado.</p>
          <AppLink
            href={tvGuidePath()}
            className={cx(
              buttonClass({ variant: 'quiet' }),
              '-ml-2 self-start',
            )}
          >
            {TV_GUIDE.open}
          </AppLink>
        </>
      )}
      {devices.length > 0 && (
        <LinkList
          items={devices.map((device) => ({
            href: householdTechnicalPath(slug, DEVICE_VIEW + device.id),
            label: device.label,
            hint: lastUse(device),
          }))}
        />
      )}
      {unused.length > 0 && <Clean household={slug} devices={unused} />}
    </section>
  )
}

/** What whoever is in the Casa does with its TVs (#4068), where the Ajustes
 * técnicos are closed: connecting one and controlling one. */
export const HouseholdTvs = ({
  household,
  self,
}: {
  household: string
  self: string
}) => (
  <section aria-labelledby="tvs-titulo" className="flex flex-col gap-2">
    <h2 id="tvs-titulo" className="text-title-m">
      TV
    </h2>
    <HouseholdRemote household={household} self={self} />
    <AppLink
      href="/tv"
      className={cx(buttonClass({ variant: 'quiet' }), '-ml-2 self-start')}
    >
      Conectar uma TV
    </AppLink>
  </section>
)

/** Limpar: the devices it would disconnect, then the button. */
function Clean({
  household,
  devices,
}: {
  household: string
  devices: ReturnType<typeof namedDevices<Device>>
}) {
  return (
    <FoldRow rule={false} summary={WORDS.clean}>
      <p className="text-body-m text-fg-2">{WORDS.cleanLead}</p>
      <ul className="flex flex-col gap-2">
        {devices.map((device) => (
          <li key={device.id}>
            {device.label}
            <span className="block text-caption text-fg-2">
              {lastUse(device)}
            </span>
          </li>
        ))}
      </ul>
      <DeviceForm
        values={{
          casa: household,
          limpar: devices.map(({ id }) => id).join(','),
        }}
      >
        {(busy) => (
          <Button type="submit" variant="danger" disabled={busy}>
            {WORDS.cleanSubmit(devices.length)}
          </Button>
        )}
      </DeviceForm>
    </FoldRow>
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

const approvalButton = (title: string) => (
  <Button type="submit" variant="secondary">
    {title}
  </Button>
)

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

/** A device's page: disconnecting it, and what it asks to do for a Dono. */
export function HouseholdDevice({
  household,
  self,
  device,
  approval,
}: {
  household: HouseholdPage
  self: string
  device: NonNullable<ReturnType<typeof deviceOf>>
  /** What the device's QR asks to approve (#3039): it comes unfolded. */
  approval?: ApprovalRequest
}) {
  const { id, pairedOn } = device
  return (
    <>
      <p className="text-body-m text-fg-2">
        {lastUse(device)} · {WORDS.paired(shortDate(pairedOn))}
      </p>
      <DeviceForm values={{ casa: household.household, tv: id }}>
        {(busy) => (
          <Button type="submit" variant="danger" disabled={busy}>
            {WORDS.disconnect}
          </Button>
        )}
      </DeviceForm>
      <FoldRow summary={WORDS.approve} open={approval !== undefined}>
        {deviceApprovals(household, self, id, approval)}
      </FoldRow>
    </>
  )
}

import { ApprovalForm } from '@filmes/finder/approval'
import { BrowserCasting } from '@filmes/finder/casting'
import {
  DEVICE_WORDS as WORDS,
  HOUSEHOLD_PAGE,
  householdTechnicalPath,
  namedDevices,
} from '@filmes/finder/household-page'
import { tvSubmit } from '#/content/lists'
import type { HouseholdPage } from '#/platform/households'
import { shortDate } from './dates'
import { AppLink, Button } from './ds/button'
import { buttonClass, FIELD } from './ds/button-class'
import { FoldRow } from './ds/fold-row'
import { InlineIcon } from './ds/icons'
import { LinkList } from './ds/link-list'
import { Alert } from './ds/notice'
import { ValidatedForm } from './post-form'

// The Aparelhos of a Casa's Ajustes técnicos (#3204, spec #3166, D31): each
// device once, with its name and last use, and a page of its own for
// disconnecting it and for the approvals by code. Limpar lists the ones not
// used for 30 days before it disconnects any.

type Device = NonNullable<HouseholdPage['tvs']>[number]

const lastUse = ({ usedOn }: Device) =>
  usedOn ? WORDS.used(shortDate(usedOn)) : WORDS.unknown

/** The view of a device's page, in `?ajustes=`. */
const VIEW = 'aparelho-'

/** The device a view of Ajustes técnicos is of; none for one disconnected
 * since. */
export const deviceOf = ({ tvs }: HouseholdPage, view: string) =>
  namedDevices(tvs ?? []).find(({ id }) => VIEW + id === view)

/** The list, with the way to connect one more. */
export function HouseholdDevices({ household }: { household: HouseholdPage }) {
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
      {household.tvs === null && (
        <Alert>Não foi possível consultar os aparelhos desta Casa.</Alert>
      )}
      {household.tvs?.length === 0 && (
        <p className="text-body-m text-fg-2">Nenhum aparelho conectado.</p>
      )}
      {devices.length > 0 && (
        <LinkList
          items={devices.map((device) => ({
            href: householdTechnicalPath(slug, VIEW + device.id),
            label: device.label,
            hint: lastUse(device),
          }))}
        />
      )}
      {unused.length > 0 && <Clean household={slug} devices={unused} />}
    </section>
  )
}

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
      <ValidatedForm
        action="/tv"
        submit={tvSubmit}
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
      </ValidatedForm>
    </FoldRow>
  )
}

function remoteButton(title: string, run: () => void, key = title) {
  return (
    <Button key={key} variant="secondary" onClick={run}>
      {title}
    </Button>
  )
}

const approvalButton = (title: string) => (
  <Button type="submit" variant="secondary">
    {title}
  </Button>
)

function deviceApprovals(household: HouseholdPage, self: string, id: string) {
  const approval = {
    slug: household.household,
    holder: self,
    field: FIELD,
    submit: approvalButton,
  }
  return (
    <>
      <ApprovalForm {...approval} id={id} />
      <ApprovalForm {...approval} id={id} personal={self} />
      {household.members
        .filter((member) => !member.owner && member.person !== self)
        .map((member) => (
          <ApprovalForm
            key={member.person}
            {...approval}
            id={id}
            personal={member.person}
            keeper
          />
        ))}
    </>
  )
}

/** A device's page: sending it a title, disconnecting it, and what it asks
 * to do for a Dono. */
export function HouseholdDevice({
  household,
  self,
  device,
}: {
  household: HouseholdPage
  self: string
  device: NonNullable<ReturnType<typeof deviceOf>>
}) {
  const { id, target, pairedOn, label } = device
  const viewer = household.members.find((member) => member.person === self)
  return (
    <>
      <p className="text-body-m text-fg-2">
        {lastUse(device)} · {WORDS.paired(shortDate(pairedOn))}
      </p>
      {target && (
        <BrowserCasting
          household={household.household}
          person={self}
          viewer={viewer?.name ?? self}
          id={id}
          name={label}
          field={FIELD}
          button={remoteButton}
        />
      )}
      <ValidatedForm
        action="/tv"
        submit={tvSubmit}
        values={{ casa: household.household, tv: id }}
      >
        {(busy) => (
          <Button type="submit" variant="danger" disabled={busy}>
            {WORDS.disconnect}
          </Button>
        )}
      </ValidatedForm>
      <FoldRow summary={WORDS.approve}>
        {deviceApprovals(household, self, id)}
      </FoldRow>
    </>
  )
}

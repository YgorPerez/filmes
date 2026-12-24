import { useEffect, type ReactNode } from 'react'
import { useLocation, useRouter } from '@tanstack/react-router'
import { HOUSEHOLDS } from '@filmes/finder/administration'
import {
  HOUSEHOLD_PAGE,
  householdTechnicalPath,
  managersLine,
} from '@filmes/finder/household-page'
import type { ApprovalRequest } from './approval-request'
import { householdPath, type HouseholdRefusal } from '#/content/session-request'
import { Alert } from './ds/notice'
import { Screen } from './ds/page-head'
import { HouseholdAccess } from './household-access'
import { HouseholdDevice, HouseholdDevices } from './household-devices'
import { HouseholdService, HouseholdServiceRows } from './household-services'
import {
  approvalProblem,
  DEVICE_VIEW,
  deviceOf,
  isService,
  serviceTitle,
  type HouseholdPage,
} from './household-view'

// A Casa's Ajustes técnicos (#2988, #3204), views of its page: the list
// (`?ajustes=tecnicos`) with Entrar na Casa (#3205), the services and the
// devices, and a page for each service (`?ajustes=deepl`) and each device
// (`?ajustes=aparelho-<id>`). No form shows until it is asked for. The
// Casa's first page says nothing of them but the way here.

type TechnicalProps = {
  household: HouseholdPage
  self: string
  /** What `?ajustes=` asks for; absent for a QR's approval. */
  view: string | undefined
  /** What the QR of a device asks to approve (#3039), on that device's page. */
  approval?: ApprovalRequest
  refusal: HouseholdRefusal | undefined
  /** What the page's last form did. */
  notice: ReactNode
}

export function TechnicalScreen({
  household,
  self,
  approval,
  view: asked,
  refusal,
  notice,
}: TechnicalProps) {
  const slug = household.household
  const view = asked ?? (approval && DEVICE_VIEW + approval.device)
  const list = {
    href: householdTechnicalPath(slug),
    label: HOUSEHOLD_PAGE.technical,
  }
  if (view && isService(view))
    return (
      <Screen beside title={serviceTitle(household, view)} back={list}>
        {notice}
        <HouseholdService
          household={household}
          service={view}
          refusal={refusal}
        />
      </Screen>
    )
  const device = view && deviceOf(household, view)
  const problem = approval && approvalProblem(household, self, approval)
  if (device)
    return (
      <Screen beside title={device.label} back={list}>
        {notice}
        {problem && <Alert>{problem}</Alert>}
        <HouseholdDevice
          household={household}
          self={self}
          device={device}
          approval={approval}
        />
      </Screen>
    )
  return (
    <Screen
      beside
      title={HOUSEHOLD_PAGE.technical}
      back={{ href: householdPath(slug), label: household.name }}
    >
      {notice}
      {refusal && <Alert>{HOUSEHOLDS.refusals[refusal]}</Alert>}
      {problem && <Alert>{problem}</Alert>}
      <TechnicalList household={household} self={self} refusal={refusal} />
    </Screen>
  )
}

/** Who may change them, then each part. */
function TechnicalList({
  household,
  self,
  refusal,
}: Pick<TechnicalProps, 'household' | 'self' | 'refusal'>) {
  useOldAddress(household.household, /^(debrid|deepl|opensubtitles)$/)
  return (
    <>
      <p className="text-body-m text-fg-2">
        {managersLine(household.members, self)}
      </p>
      <div className="flex flex-col gap-section">
        <HouseholdAccess household={household} refused={refusal === 'acesso'} />
        <HouseholdServiceRows household={household} />
        <HouseholdDevices household={household} self={self} />
      </div>
    </>
  )
}

/** A part had its address on the Casa's first page until #2988, and each
 * service on the list until #3204: a link saved then still leads to its
 * part, for the ones `moved` from here. */
export function useOldAddress(slug: string, moved: RegExp) {
  const router = useRouter()
  const hash = useLocation({ select: (location) => location.hash })
  const href = !moved.test(hash)
    ? null
    : isService(hash)
      ? householdTechnicalPath(slug, hash)
      : `${householdTechnicalPath(slug)}#${hash}`
  useEffect(() => {
    if (href) void router.navigate({ href, replace: true })
  }, [router, href])
}

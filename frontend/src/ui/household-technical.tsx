import { useEffect, type ReactNode } from 'react'
import { useLocation, useRouter } from '@tanstack/react-router'
import { HOUSEHOLDS } from '@filmes/finder/administration'
import {
  HOUSEHOLD_PAGE,
  householdTechnicalPath,
  managersLine,
} from '@filmes/finder/household-page'
import { householdPath, type HouseholdRefusal } from '#/content/session-request'
import type { HouseholdPage } from '#/platform/households'
import { FoldSection } from './ds/fold-section'
import { Alert } from './ds/notice'
import { Screen } from './ds/page-head'
import { HouseholdAccessForm } from './household-access'
import {
  deviceOf,
  HouseholdDevice,
  HouseholdDevices,
} from './household-devices'
import {
  HouseholdService,
  HouseholdServiceRows,
  isService,
  serviceTitle,
} from './household-services'

// A Casa's Ajustes técnicos (#2988, #3204), views of its page: the list
// (`?ajustes=tecnicos`) with the Acesso compartilhado, the services and the
// devices, and a page for each service (`?ajustes=deepl`) and each device
// (`?ajustes=aparelho-<id>`). No form shows until it is asked for. The
// Casa's first page says nothing of them but the way here.

type TechnicalProps = {
  household: HouseholdPage
  self: string
  /** What `?ajustes=` asks for. */
  view: string
  refusal: HouseholdRefusal | undefined
  /** What the page's last form did. */
  notice: ReactNode
}

export function TechnicalScreen({
  household,
  self,
  view,
  refusal,
  notice,
}: TechnicalProps) {
  const slug = household.household
  const list = {
    href: householdTechnicalPath(slug),
    label: HOUSEHOLD_PAGE.technical,
  }
  if (isService(view))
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
  const device = deviceOf(household, view)
  if (device)
    return (
      <Screen beside title={device.label} back={list}>
        {notice}
        <HouseholdDevice household={household} self={self} device={device} />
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
        <SharedAccess household={household} refused={refusal === 'acesso'} />
        <HouseholdServiceRows household={household} />
        <HouseholdDevices household={household} />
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
  useEffect(() => {
    if (moved.test(hash))
      void router.navigate({
        href: isService(hash)
          ? householdTechnicalPath(slug, hash)
          : `${householdTechnicalPath(slug)}#${hash}`,
        replace: true,
      })
  }, [router, slug, hash, moved])
}

/** The Acesso compartilhado, folded, with whether it is on (#2135). A link
 * to it opens it. */
function SharedAccess({
  household: { household, access },
  refused,
}: {
  household: HouseholdPage
  refused: boolean
}) {
  const linked =
    useLocation({ select: (location) => location.hash }) === 'acesso'
  return (
    <FoldSection
      id="acesso"
      title={HOUSEHOLD_PAGE.access}
      summary={
        access.opened
          ? HOUSEHOLDS.page.access(access.status)
          : HOUSEHOLD_PAGE.unread
      }
      open={refused || linked}
    >
      <p className="max-w-[60ch] text-body-m text-pretty text-fg-2">
        Para escolher um perfil e ver as Prateleiras, use um identificador de 4
        a 48 letras sem acentos, números ou hífens e uma senha de pelo menos 4
        caracteres. Salvar encerra os acessos compartilhados anteriores.
      </p>
      <HouseholdAccessForm household={household} />
    </FoldSection>
  )
}

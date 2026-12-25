// Relatórios de falha (#2930): the switch of the profile in use, in Ajustes.
import { memo } from 'react'
import { PinPrompt } from './access'
import { client, device, home, openWeb } from './app-device'
import { type Menu, type Screen, type ShelfScreen } from './app-screens'
import { FailureReportsScreen } from './failure-notice'
import { type Pages } from './use-app'

/** The page of `person`, as Ajustes read her profile now. */
export function reportsOf(person: string, menu: Menu): Screen {
  const profile = menu.home.profiles.find((p) => p.person === person)
  return profile ? { kind: 'reports', profile, menu } : menu
}

/** From the strip on the phone's Início, with Ajustes behind it. */
export function seeReports(
  { open }: Pick<Pages['home'], 'open'>,
  back: ShelfScreen,
) {
  void open(
    async () => {
      const next = await home()
      return next.kind === 'profiles'
        ? reportsOf(back.chooser.person, {
            kind: 'menu',
            settings: true,
            home: next,
            back,
            focus: 'reports',
          })
        : next
    },
    { shape: 'list', tab: 'you' },
  )
}

export const ReportsPage = memo(function ReportsPage({
  back,
  requestAndReread,
  screen,
  setScreen,
}: Pages['reports'] & { screen: Extract<Screen, { kind: 'reports' }> }) {
  const { profile } = screen
  // Você reads the profiles again, which locks the ones with a PIN.
  return profile.locked ? (
    <PinPrompt
      profile={profile}
      television={device.television}
      unlock={client.unlock}
      cancel={back}
      done={() =>
        setScreen({ ...screen, profile: { ...profile, locked: false } })
      }
    />
  ) : (
    <FailureReportsScreen
      person={profile.person}
      request={requestAndReread}
      policy={device.television ? undefined : () => openWeb('/privacidade')}
      back={back}
    />
  )
})

// Serviços conectados (#4231): the phone's screen and the TV's, each with what
// it reads and does on this device.
import { useFocusEffect } from 'expo-router'
import { memo, useCallback, useState } from 'react'
import {
  account,
  approvalQr,
  client,
  device,
  home,
  network,
  openSource,
  pages,
  siteQr,
} from './app-device'
import { type Menu, type Screen, type ShelfScreen } from './app-screens'
import { MAL_EXPORT } from './service-connections'
import { SERVICES_PATH, serviceSitePath } from './site-pages'
import { ServicesScreen } from './services-screen'
import { ServicesTvScreen } from './services-tv-screen'
import { type Pages } from './use-app'

/** From the browser, where she connected one, with Ajustes behind it. */
export function openServices(
  { open }: Pick<Pages['home'], 'open'>,
  back: ShelfScreen,
) {
  void open(
    async () => {
      const next = await home()
      if (next.kind !== 'profiles') return next
      const menu: Menu = {
        kind: 'menu',
        settings: true,
        home: next,
        back,
        focus: 'services',
      }
      return {
        kind: 'services',
        person: back.chooser.person,
        id: next.id,
        menu,
      }
    },
    { shape: 'list', tab: 'you' },
  )
}

/** Her approval of this TV and what it opens (`server/tv-services.ts`). */
const onTv = (id: string, person: string) => ({
  async start() {
    const { code, household } = await network('administrar', {
      action: 'start',
      personal: person,
    })
    return {
      code: String(code),
      approval: await approvalQr({ household, device: id, code, person }),
    }
  },
  services: () => network('administrar', { action: 'servico-lista', person }),
  code: (service: string) =>
    network('administrar', { action: 'servico-codigo', person, service }),
  ask: () => network('administrar', { action: 'servico-espera', person }),
  leave: () =>
    // The approval ends by itself in minutes if this never arrives.
    void network('administrar', { action: 'exit' }).catch(() => undefined),
})

export const ServicesPage = memo(function ServicesPage({
  back,
  openPlace,
  screen,
  setScreen,
}: Pages['services'] & { screen: Extract<Screen, { kind: 'services' }> }) {
  const { person, id, menu } = screen
  const [front, setFront] = useState(true)
  useFocusEffect(
    useCallback(() => {
      setFront(true)
      return () => setFront(false)
    }, []),
  )
  if (device.television)
    return (
      <ServicesTvScreen
        id={id}
        person={person}
        qr={() => siteQr(SERVICES_PATH)}
        steps={id === undefined ? undefined : onTv(id, person)}
        pin={{
          name:
            menu.home.profiles.find((p) => p.person === person)?.name ?? person,
          locked: () => pages.locked([person]),
          unlock: client.unlock,
        }}
        back={back}
      />
    )
  return (
    <ServicesScreen
      account={account}
      person={person}
      front={front}
      back={back}
      toAccount={() =>
        setScreen({ kind: 'you', back: { ...menu, focus: 'account' } })
      }
      openSite={(service) => account.openSite(serviceSitePath(service))}
      importList={(have) => {
        setScreen({
          kind: 'import',
          menu,
          profile: menu.home.profiles.find((p) => p.person === person) ?? {
            person,
            name: person,
          },
          back: screen,
          myAnimeList: true,
        })
        if (!have) openSource(MAL_EXPORT)
      }}
      openUrl={openSource}
      openTitle={(title, show) => openPlace({ page: 'title', id: title, show })}
      find={(name) => openPlace({ page: 'explore', filters: { q: name } })}
    />
  )
})

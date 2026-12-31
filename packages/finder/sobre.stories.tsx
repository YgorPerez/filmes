import { useState } from 'react'
import { Pressable, View } from 'react-native'
import { AboutRest, TestVersions, VersionCard } from './about-parts'
import { ABOUT, type UpdateState } from './about-words'
import { Brand } from './cinema'
import { BackLink, PageTitle } from './page-parts'
import { framed, framedLight, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { ORIGIN } from './story-you'

// Sobre o Finder on the phone and the TV (#2945): up to date, and with an
// update waiting. The page itself (`about-screen.tsx`) reads the device.

export default {
  title: 'Screens/Sobre',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

function Sobre({
  television,
  state,
  message,
}: {
  television: boolean
  state: UpdateState
  message?: string
}) {
  return (
    <ScreenFrame television={television} tab="you">
      <BackLink label="Você" onPress={press} />
      <PageTitle>{ABOUT.title}</PageTitle>
      <View className="mt-4 gap-section">
        <View className="gap-group">
          <VersionCard
            logo={!television && <Brand />}
            version="1.2.0"
            build="1106 · 4f1c9a2e"
            state={state}
            message={message}
            check={press}
            update={press}
          />
          <TestVersions on={false} toggle={press} />
        </View>
        <AboutRest
          television={television}
          origin={ORIGIN}
          guide={press}
          open={press}
        />
      </View>
      {/* Relatar problema, which the app puts under every page. */}
      <View testID="under" />
    </ScreenFrame>
  )
}

export const Phone = {
  ...phone,
  render: () => <Sobre television={false} state="current" />,
}

export const PhoneUpdateReady = {
  ...phone,
  render: () => <Sobre television={false} state="ready" />,
}

export const PhoneLight = {
  ...phone,
  decorators: [framedLight],
  render: () => <Sobre television={false} state="failed" />,
}

export const TV = {
  ...tv,
  render: () => <Sobre television state="current" />,
}

export const TVUpdateReady = {
  ...tv,
  render: () => <Sobre television state="ready" />,
}

function Opens() {
  const [open, tap] = useState(false)
  if (open) return <Sobre television={false} state="checking" />
  return <Pressable testID="open" onPress={() => tap(true)} />
}

/** The tap is answered by the page's name, and the news come after it
 * (#5054). */
export const NameFirst = {
  ...phone,
  render: () => <Opens />,
  play: async ({ canvasElement }: { canvasElement: HTMLElement }) => {
    const drawn: string[] = []
    const says = (text: string) => canvasElement.textContent.includes(text)
    const under: number[] = []
    const observer = new MutationObserver(() => {
      drawn.push([ABOUT.title, ABOUT.news].filter(says).join(' + '))
      const row = canvasElement.querySelector('[data-testid="under"]')
      if (row) under.push(row.getBoundingClientRect().top)
    })
    observer.observe(canvasElement, { subtree: true, childList: true })
    canvasElement.querySelector<HTMLElement>('[data-testid="open"]')?.click()
    for (let i = 0; i < 60 && !says(ABOUT.legal); i++)
      await new Promise(requestAnimationFrame)
    observer.disconnect()
    if (drawn[0] !== ABOUT.title || !says(ABOUT.legal))
      throw Error(`Drawn: ${drawn.join(', ')}`)
    if (under.some((top) => top < window.innerHeight))
      throw Error(`What is under the page showed at ${under.join(', ')}`)
  },
}

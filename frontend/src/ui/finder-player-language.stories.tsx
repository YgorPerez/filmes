import type { Meta, StoryObj } from '@storybook/react-vite'
import { QueryClient, QueryClientProvider } from '@tanstack/react-query'
import type { ComponentProps } from 'react'
import { expect, within } from 'storybook/test'
import { dark } from './ds/theme-decorators'
import { LanguageInVoice, LanguageLine } from './finder-player-language'
// The player brings these classes, and there is none here.
import './finder-player.css'

// The one line about the language she wanted (#3186), under the picture and over it, and what Voz keeps of it.

/** No story asks the server for the APK. */
const client = new QueryClient({
  defaultOptions: { queries: { enabled: false } },
})

const idle = () => undefined
const app = {
  language: 'pt-BR',
  converter: false,
  href: '/filme/tt9000101#player',
  continueInApp: (plain: string) => Promise.resolve(plain),
}
const inApp = {
  key: 'app pt-BR',
  line: 'Português não toca aqui.',
  short: 'Abrir no app',
  app,
  onInstall: idle,
}

/** The line over or under a picture, and Voz's part below them. */
function Player({
  way,
  under,
}: Pick<ComponentProps<typeof LanguageLine>, 'way' | 'under'>) {
  const line = (
    <LanguageLine way={way} seen={{ leave: idle, close: idle }} under={under} />
  )
  return (
    <QueryClientProvider client={client}>
      <div className="flex flex-col gap-section font-ui text-fg">
        <div>
          <div className="@container relative aspect-video w-full rounded-md bg-sunken">
            {!under && line}
          </div>
          {under && line}
        </div>
        <LanguageInVoice
          way={way}
          player={{ preferredInApp: way?.app, vlc: undefined }}
        />
      </div>
    </QueryClientProvider>
  )
}

const meta = {
  title: 'Finder/Web player language',
  component: Player,
  decorators: dark,
  args: { way: inApp, under: true },
} satisfies Meta<typeof Player>
export default meta

export const UnderThePicture: StoryObj<typeof meta> = {
  play: async ({ canvasElement }) => {
    const canvas = within(canvasElement)
    await expect(
      canvas.getByRole('link', { name: 'Abrir no app' }),
    ).toBeVisible()
    await expect(
      canvas.getByRole('link', { name: 'Continuar em português no app' }),
    ).toBeVisible()
  },
}

export const OverThePicture: StoryObj<typeof meta> = { args: { under: false } }

/** A source in her language that plays here. */
export const PlaysHere: StoryObj<typeof meta> = {
  args: {
    way: {
      key: 'ready de',
      line: 'Alemão já toca aqui.',
      short: 'Trocar',
      note: 'Encontramos uma fonte em alemão.',
      action: 'Trocar para alemão',
      press: idle,
      onInstall: idle,
    },
  },
}

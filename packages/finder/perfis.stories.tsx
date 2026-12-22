import { Text } from 'react-native'
import { Choice, label, Viewers, WatchTogether } from './access'
import { HOUSEHOLD } from './story-household'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'

// Perfis on the phone and the TV (#2723): "Quem está assistindo?" over the
// Casa's profiles, one under a PIN and one Infantil, with Ana and Iara
// marked as last time; then the session code and Gerenciar perfis, as
// `views.profiles` in `index.tsx` draws them. Outside her shell.

export default {
  title: 'Screens/Perfis',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

function Perfis({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television}>
      <Viewers
        unlock={async () => undefined}
        television={television}
        origin="https://finder.temestudo.cloud"
        profiles={HOUSEHOLD}
        last={{ people: ['ana', 'iara'], chooser: 'ana' }}
        choose={press}
      />
      <Choice onPress={press}>
        <Text className={label}>Tenho um código de Sessão</Text>
      </Choice>
      <Choice quiet onPress={press}>
        <Text className={label}>Gerenciar perfis</Text>
      </Choice>
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Perfis television={false} /> }

type Play = {
  canvas: { findByText: (text: string) => Promise<HTMLElement> }
  userEvent: { click: (element: Element) => Promise<void> }
}

/** Assistir junto, the shared sheet over the page (#2885). */
export const PhoneTogether = {
  ...phone,
  render: () => (
    <ScreenFrame television={false} tab="today">
      <WatchTogether
        unlock={async () => undefined}
        profiles={HOUSEHOLD}
        viewers={HOUSEHOLD.slice(0, 1)}
        apply={press}
      />
    </ScreenFrame>
  ),
  play: async ({ canvas, userEvent }: Play) => {
    await userEvent.click(await canvas.findByText('Assistir junto'))
    if (!document.body.textContent?.includes('Quem vai assistir?'))
      throw new Error('The sheet did not open')
  },
}

export const TV = { ...tv, render: () => <Perfis television /> }

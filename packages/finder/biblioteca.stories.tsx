import { Text } from 'react-native'
import { Choice, label, PinPrompt } from './access'
import { DownloadDestination, Library } from './downloads'
import { HOUSEHOLD, SAVED } from './story-household'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'
import { downloads } from './story-titles'

// Her downloads on this device, `/downloads/$pessoa`, on the phone and the
// TV (#2723): a film, one still on its way and two episodes of a season,
// as `views.library` in `index.tsx` draws them. A profile under a PIN asks
// for it first (`views.unlock`): the Pin stories. The phone's inbox of
// titles sent from the site shows only with one pending, and is left out.

export default {
  title: 'Screens/Biblioteca',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined
const done = async () => undefined

function Biblioteca({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television}>
      <Choice onPress={press}>
        <Text className={label}>Voltar aos downloads</Text>
      </Choice>
      <DownloadDestination client={downloads} television={television} />
      <Library
        name="Ana"
        films={SAVED}
        discard={done}
        retry={done}
        play={press}
      />
    </ScreenFrame>
  )
}

function Pin({ television }: { television: boolean }) {
  const teo = HOUSEHOLD.find((profile) => profile.locked)!
  return (
    <ScreenFrame television={television} center>
      <PinPrompt
        profile={teo}
        unlock={done}
        television={television}
        done={press}
        cancel={press}
      />
    </ScreenFrame>
  )
}

export const Phone = {
  ...phone,
  render: () => <Biblioteca television={false} />,
}

export const TV = { ...tv, render: () => <Biblioteca television /> }

export const PhonePin = { ...phone, render: () => <Pin television={false} /> }

export const TVPin = { ...tv, render: () => <Pin television /> }

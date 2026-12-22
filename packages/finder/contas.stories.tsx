import { Text } from 'react-native'
import { Choice, label } from './access'
import { body, heading } from './cinema'
import { ScreenFrame } from './story-screen'
import { framed, phone, tv } from './story-rooms'
import { PROFILES } from './story-you'

// Perfil (the Casa's profiles) on the phone and the TV (#2723): who to
// change audio, legendas, PIN and Visibilidade of, when the one on the
// screen is not hers. The same page `index.tsx` draws for `accounts`.

export default {
  title: 'Screens/Contas',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

function Contas({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television} tab="you" center>
      <Text accessibilityRole="header" className={heading}>
        Perfil
      </Text>
      <Text className={body}>
        Escolha seu perfil para mudar áudio, legendas, PIN e quem vê seu
        histórico. Só você pode autorizar essas mudanças.
      </Text>
      {PROFILES.map(({ person, name }, index) => (
        <Choice key={person} preferred={index === 0} onPress={press}>
          <Text className={label}>
            {name} · @{person}
          </Text>
        </Choice>
      ))}
      <Choice onPress={press}>
        <Text className={label}>Voltar</Text>
      </Choice>
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Contas television={false} /> }

export const TV = { ...tv, render: () => <Contas television /> }

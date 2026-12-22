import { Text } from 'react-native'
import { Choice, label } from './access'
import { body, heading } from './cinema'
import { framed, phone, tv } from './story-rooms'
import { ScreenFrame } from './story-screen'

// The page that failed (#2723), app-only and with no path of its own: it
// stands over the page she was on, in her shell when she is in it. Her
// shelves that did not open, with Tentar novamente first, as
// `views.error` in `index.tsx` draws it.

export default {
  title: 'Screens/Erro',
  decorators: [framed],
  parameters: { layout: 'fullscreen' },
}

const press = () => undefined

function Erro({ television }: { television: boolean }) {
  return (
    <ScreenFrame television={television} tab="today" center>
      <Text accessibilityRole="alert" className={heading}>
        Não foi possível abrir as prateleiras
      </Text>
      <Text className={body}>
        Tente de novo ou volte para escolher outro perfil.
      </Text>
      <Choice primary preferred onPress={press}>
        <Text className={label}>Tentar novamente</Text>
      </Choice>
      <Choice onPress={press}>
        <Text className={label}>Voltar ao Início</Text>
      </Choice>
      <Choice onPress={press}>
        <Text className={label}>Downloads</Text>
      </Choice>
      <Choice quiet onPress={press}>
        <Text className={body}>Versões e atualizações</Text>
      </Choice>
    </ScreenFrame>
  )
}

export const Phone = { ...phone, render: () => <Erro television={false} /> }

export const TV = { ...tv, render: () => <Erro television /> }

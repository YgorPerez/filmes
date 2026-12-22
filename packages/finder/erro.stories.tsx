import { Text } from 'react-native'
import { Choice, label, primaryLabel } from './access'
import { body } from './cinema'
import { PageTitle } from './page-parts'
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
    <ScreenFrame television={television} tab="today">
      <PageTitle alert>Não foi possível abrir as prateleiras</PageTitle>
      <Text className={body}>
        Tente de novo ou volte para escolher outro perfil.
      </Text>
      <Choice primary preferred onPress={press}>
        <Text className={primaryLabel}>Tentar novamente</Text>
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

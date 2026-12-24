// A page that did not open.
import { Text } from 'react-native'
import { Choice, primaryLabel } from './access'
import { button } from './app-buttons'
import { device, home } from './app-device'
import { type Screen } from './app-screens'
import { body } from './cinema'
import { PageTitle } from './page-parts'
import { type App } from './use-app'

/** What failed, and the ways out of it. */
export function errorPage(
  app: App,
  screen: Extract<Screen, { kind: 'error' }>,
) {
  const { downloads, goHome, lastShelf, open, returnHome, shelfShell } = app
  const shelves = screen.options?.shelves
  return (
    <>
      <PageTitle alert>
        {shelves
          ? 'Não foi possível abrir as prateleiras'
          : shelfShell
            ? 'Não foi possível abrir esta página'
            : 'Não foi possível abrir o Finder'}
      </PageTitle>
      <Text className={body}>
        {shelves
          ? screen.timeout
            ? 'O servidor demorou para responder. Tente de novo com a mesma seleção.'
            : 'Tente de novo ou volte para escolher outro perfil.'
          : 'Confira sua conexão e tente de novo.'}
      </Text>
      <Choice
        primary
        preferred
        onPress={() =>
          screen.retry ? void open(screen.retry, screen.options) : returnHome()
        }
      >
        <Text className={primaryLabel}>Tentar novamente</Text>
      </Choice>
      {lastShelf.last()
        ? button('Voltar ao Início', shelfShell ? goHome : returnHome)
        : shelves &&
          device.television &&
          button('Voltar aos perfis', () => void open(home))}
      {button('Downloads', downloads)}
    </>
  )
}

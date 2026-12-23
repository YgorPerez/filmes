import type { Meta, StoryObj } from '@storybook/react-vite'
import type { Credit } from '@filmes/engine'
import { CreditsShell } from '../credits-shell'
import { Credits } from '../login'
import { ABOUT_BACK } from '../dates'
import { onScreen, STORY_OWNER } from './screen.fixture'

// `/creditos`, the sources' credits (#292), as a Dono reads them in the app
// shell, with the way back to Sobre o Finder. A few of the engine's sources, with their notices.

const credits: readonly Credit[] = [
  {
    source: 'IMDb',
    url: 'https://www.imdb.com',
    notice:
      'Informações cedidas por IMDb (https://www.imdb.com), com permissão.',
  },
  {
    source: 'TMDB',
    url: 'https://www.themoviedb.org',
    notice:
      'Este produto usa a API do TMDB, mas não é endossado nem certificado pelo TMDB.',
  },
  {
    source: 'Wikidata',
    url: 'https://www.wikidata.org',
    notice: 'Dados do Wikidata, em domínio público (CC0).',
  },
  {
    source: 'Metacritic',
    url: 'https://www.metacritic.com',
    notice:
      'Metacritic e Metascore são marcas da Fandom; o Finder não é endossado por ela.',
  },
]

export default {
  title: 'Screens/Creditos',
  component: Credits,
  ...onScreen('/creditos', 'none'),
  args: { credits, back: ABOUT_BACK },
  render: (args) => (
    <CreditsShell owner={STORY_OWNER}>
      <Credits {...args} />
    </CreditsShell>
  ),
} satisfies Meta<typeof Credits>

export const Web: StoryObj<typeof Credits> = {}

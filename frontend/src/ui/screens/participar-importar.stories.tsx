import type { Meta, StoryObj } from '@storybook/react-vite'
import { SagaPicker } from '../film-lookup'
import { GuestImport, GuestMoreSources } from '../guest-link'
import { GuestFrame } from './guest-frame.fixture'
import { LINK_KEY, LINK_SESSION } from './guest-samples.fixture'
import { onScreen } from './screen.fixture'

// `/participar/importar`, a guest's own taste on the link (#399, #1490):
// her Letterboxd or Trakt, the other sources folded and the Sagas, right
// after "Não estou na lista", with Pular.

const QUERY = `sessao=${LINK_SESSION}&chave=${LINK_KEY}&presente=iara`
const POST = `/participar/importar/enviar?${QUERY}`

/** No saga is read: the story asks no server. */
const NO_READS = {
  search: async () => null,
  films: async () => null,
}

const SAGAS = [
  { id: 'Q1', label: 'O Auto da Compadecida', films: 2, poster: null },
  { id: 'Q2', label: 'Tropa de Elite', films: 2, poster: null },
  { id: 'Q3', label: 'O Senhor dos Anéis', films: 3, poster: null },
]

export default {
  title: 'Screens/ParticiparImportar',
  component: GuestImport,
  ...onScreen(`/participar/importar?${QUERY}&inicio=1`, 'none'),
  args: {
    guest: true,
    action: POST,
    back: `/participar?${QUERY}`,
    skip: `/participar/perguntas?${QUERY}`,
    more: (
      <GuestMoreSources
        more={{
          file: `${POST}&de=outro`,
          csv: `${POST}&de=csv`,
          person: 'iara',
          preview: async () => ({
            ok: false,
            message: 'Sem prévia na história.',
          }),
        }}
      />
    ),
    sagas: (
      <SagaPicker
        guest
        sagas={SAGAS}
        readers={NO_READS}
        action={`/participar/importar/sagas?${QUERY}`}
      />
    ),
  },
  render: (args) => (
    <GuestFrame>
      <GuestImport {...args} />
    </GuestFrame>
  ),
} satisfies Meta<typeof GuestImport>

export const Web: StoryObj<typeof GuestImport> = {}
